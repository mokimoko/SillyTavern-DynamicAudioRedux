/*
 * dataStore.js — Persistent library/playlist storage for Dynamic Audio Redux.
 *
 * Single file: user/files/dar_library.json
 * Replaces the use of extension_settings.audio.{track_metadata,playlists,
 * character_defaults} as canonical storage. Settings.json keeps only
 * config/UI state; this file owns curated data.
 *
 * Persistence strategy:
 *   - Loaded once on init() (cached in memory)
 *   - Hydrates trackLibrary.metadata + extension_settings.audio.playlists
 *     so existing read sites keep working without changes
 *   - Listens to playlist edits and
 *     debounces them alongside metadata and folder edits
 *   - Serialized saves back up the last good library before overwriting
 *   - Unreadable libraries load in memory with disk writes blocked
 *
 * Migration: on first run with no file, seeds from
 *   extension_settings.audio.{track_metadata,playlists,character_defaults}
 */

import { extension_settings } from '../../../../extensions.js';

import {
    DEBUG_PREFIX,
    trackLibrary,
    audioEvents,
    debugLog,
} from './state.js';
import { darToast } from './ui.js';
import { downloadLibrary, uploadLibrary, BACKUP_FILENAME } from './libraryFile.js';

const DEBOUNCE_MS = 2000;
const SCHEMA_VERSION = 1;
let cache = null;
let loaded = false;
let writable = false;
let lastGood = null;
let saveTimer = null;
let pendingSave = false;
let revision = 0;
let saveChain = Promise.resolve();

function requireWritable() {
    if (!loaded || !writable) {
        throw new Error('Audio library saves are blocked. Restore dar_library.json and reload.');
    }
}

// ============================================================
// Cache <-> in-memory views
//
// trackLibrary.metadata, extension_settings.audio.playlists, and
// extension_settings.audio.character_defaults are the in-memory shapes
// the rest of the codebase reads from. On load, we point those at our
// cached objects. On mutation (signalled via audioEvents), we snapshot
// them back into cache.{tracks,playlists,characterDefaults} and save.
// ============================================================

function createEmptyStore() {
    return {
        version: SCHEMA_VERSION,
        lastModified: new Date().toISOString(),
        tracks: {},              // url -> { tags, title, folder?, originalName?, ... }
        folders: {},             // folderName -> { addedAt, lastSyncedAt }
        playlists: {},           // name -> { type, tracks, tags, ... }
        characterDefaults: {},   // charName -> { playlist?, ... }
        keywordRules: [],         // Ordered rules; first matching rule wins per channel.
    };
}

function hydrateInMemoryShapes() {
    // Point the existing read sites at our cached objects.
    // Mutations to these objects (e.g. `trackLibrary.metadata[url] = {...}`)
    // mutate our cache in-place, so snapshotForSave() is a no-op read.
    trackLibrary.metadata = cache.tracks;

    if (!extension_settings.audio) extension_settings.audio = {};
    extension_settings.audio.playlists = cache.playlists;
    extension_settings.audio.character_defaults = cache.characterDefaults;
}

function snapshotForSave() {
    // Defensive: in case someone reassigned trackLibrary.metadata to a new
    // object (rather than mutating in place), pick that up before saving.
    cache.tracks            = trackLibrary.metadata            || cache.tracks;
    cache.playlists         = extension_settings.audio?.playlists         || cache.playlists;
    cache.characterDefaults = extension_settings.audio?.character_defaults || cache.characterDefaults;
    cache.lastModified      = new Date().toISOString();

    // Re-point hydration in case any of the above were swapped out
    hydrateInMemoryShapes();
}

// ============================================================
// Debounced persistence
// ============================================================

function scheduleSave() {
    if (!writable) return;
    pendingSave = true;
    revision++;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        saveImmediate().catch(error => {
            console.error(DEBUG_PREFIX, 'Audio library save failed:', error);
            darToast.error('Audio library could not be saved. Check your connection and the recovery backup.');
        });
    }, DEBOUNCE_MS);
}

async function saveImmediate() {
    requireWritable();
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    pendingSave = true;
    snapshotForSave();
    // Freeze the snapshot before queuing it so concurrent edits cannot change
    // a request already in flight. Back up the previous successful version first.
    const snapshot = JSON.parse(JSON.stringify(cache));
    const savingRevision = revision;
    const save = saveChain.catch(() => {}).then(async () => {
        await uploadLibrary(lastGood || snapshot, BACKUP_FILENAME);
        await uploadLibrary(snapshot);
        lastGood = snapshot;
        if (revision === savingRevision) pendingSave = false;
        debugLog('dar_library.json saved with recovery backup');
    });
    saveChain = save;
    await save;
}

function flushOnUnload() {
    // Use the same serialized writer as normal saves; a beacon could race an
    // older in-flight upload and overwrite newer data. Page exit is best effort.
    flushStore().catch(error => console.error(DEBUG_PREFIX, 'Audio library flush failed:', error));
}

export function markDirty() {
    if (loaded && writable) scheduleSave();
}

export async function flushStore() {
    requireWritable();
    if (pendingSave) await saveImmediate();
    else await saveChain;
}

export function isStoreWritable() {
    return loaded && writable;
}

// ============================================================
// Migration from extension_settings.audio (one-time on first run)
// ============================================================

function migrateFromSettings() {
    const seed = createEmptyStore();
    const audio = extension_settings.audio || {};
    let migrated = false;

    if (audio.track_metadata && Object.keys(audio.track_metadata).length > 0) {
        seed.tracks = audio.track_metadata;
        migrated = true;
        debugLog(`Migration: copied ${Object.keys(audio.track_metadata).length} track metadata entries from settings`);
    }
    if (audio.playlists && Object.keys(audio.playlists).length > 0) {
        seed.playlists = audio.playlists;
        migrated = true;
        debugLog(`Migration: copied ${Object.keys(audio.playlists).length} playlists from settings`);
    }
    if (audio.character_defaults && Object.keys(audio.character_defaults).length > 0) {
        seed.characterDefaults = audio.character_defaults;
        migrated = true;
        debugLog(`Migration: copied ${Object.keys(audio.character_defaults).length} character defaults from settings`);
    }

    if (migrated) {
        debugLog('Migrated track_metadata / playlists / character_defaults from extension_settings → user/files/dar_library.json. Settings copies retained as redundancy until next ST update.');
    }
    return JSON.parse(JSON.stringify(seed));
}

// ============================================================
// Public init — call once at extension boot
// ============================================================

export async function initDataStore() {
    if (loaded) return cache;

    let didMigrate = false;
    try {
        const existing = await downloadLibrary();
        if (existing) {
            cache = { ...createEmptyStore(), ...existing };
            lastGood = JSON.parse(JSON.stringify(cache));
            writable = true;
        } else {
            // A 404 is the only first-run signal. If a backup exists, recover
            // in memory and leave both files untouched until the user restores.
            const backup = await downloadLibrary(BACKUP_FILENAME);
            if (backup) {
                cache = { ...createEmptyStore(), ...backup };
                darToast.error('Audio library is missing. Loaded dar_library.backup.json for recovery. Saves are blocked; restore dar_library.json and reload.', { duration: 0 });
            } else {
                cache = migrateFromSettings();
                writable = true;
                didMigrate = true;
            }
        }
    } catch (error) {
        console.error(DEBUG_PREFIX, 'Audio library could not be loaded; disk writes blocked:', error);
        try {
            const backup = await downloadLibrary(BACKUP_FILENAME);
            if (backup) cache = { ...createEmptyStore(), ...backup };
        } catch (backupError) {
            console.error(DEBUG_PREFIX, 'Audio library recovery backup unavailable:', backupError);
        }
        // Keep legacy data usable, but never promote it over an unreadable file.
        if (!cache) cache = migrateFromSettings();
        darToast.error('Audio library could not be loaded. Saves are blocked to protect your files. Resolve the load error or restore dar_library.json from backup, then reload.', { duration: 0 });
    }

    hydrateInMemoryShapes();
    loaded = true;
    audioEvents.addEventListener('playlistsChanged', markDirty);
    window.addEventListener('beforeunload', flushOnUnload);
    window.addEventListener('pagehide', flushOnUnload);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushOnUnload();
    });

    if (didMigrate) {
        try { await saveImmediate(); }
        catch (error) {
            console.error(DEBUG_PREFIX, 'Initial library save failed:', error);
            darToast.error('Audio library could not be saved. Legacy settings were retained; saving will retry on the next edit.');
        }
    }
    return cache;
}

// ============================================================
// Folder registry — imported folder operations
//
// Folders are directories under user/files/ that the user has manually
// dropped audio files into and then "registered" with DAR via the folder
// import UI. Tracks from these folders live in cache.tracks with a
// `folder` field so we can group/filter/rescan/remove by folder.
// ============================================================

export function getStore() {
    if (!loaded) {
        console.warn(DEBUG_PREFIX, 'getStore() called before initDataStore() — returning empty cache');
        return createEmptyStore();
    }
    return cache;
}

export function getFolders() {
    return Object.keys(getStore().folders);
}

export function addFolder(folderName, meta = {}) {
    requireWritable();
    const store = getStore();
    if (store.folders[folderName]) return;
    store.folders[folderName] = {
        addedAt:      meta.addedAt      || new Date().toISOString(),
        lastSyncedAt: meta.lastSyncedAt || new Date().toISOString(),
    };
    scheduleSave();
}

/**
 * Remove a folder registration. By default this also strips the metadata for
 * any tracks tagged with that folder — they vanish from the library. The
 * actual audio files on disk are NOT touched.
 *
 * Returns the number of track metadata entries removed.
 */
export function removeFolder(folderName, { keepTrackMetadata = false } = {}) {
    requireWritable();
    const store = getStore();
    if (!store.folders[folderName]) return 0;

    delete store.folders[folderName];

    let removedTracks = 0;
    if (!keepTrackMetadata) {
        for (const [url, meta] of Object.entries(store.tracks)) {
            if (meta && meta.folder === folderName) {
                delete store.tracks[url];
                removedTracks++;
            }
        }
    }

    scheduleSave();
    // Fire trackListChanged so the Library tab + miniplayer refresh
    audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
    return removedTracks;
}

/**
 * Return the imported-track URLs for a given folder (or all folders if name
 * is omitted). Used by the scanner to populate trackLibrary.imported.
 */
export function getImportedTrackUrls(folderName = null) {
    const store = getStore();
    const urls = [];
    for (const [url, meta] of Object.entries(store.tracks)) {
        if (!meta || !meta.folder) continue;
        if (folderName === null || meta.folder === folderName) {
            urls.push(url);
        }
    }
    return urls;
}

/**
 * Register a batch of imported tracks at once. Used by folderImport.js after
 * the verify endpoint confirms which files exist on disk.
 *
 * `tracks` is an array of { url, originalName, folder, subfolder }.
 * Existing metadata for a URL is preserved (tags, title, etc).
 */
export function registerImportedTracks(tracks, { notify = true } = {}) {
    requireWritable();
    const store = getStore();
    let added = 0;
    let changed = false;
    for (const { url, originalName, folder, subfolder, nativeUploadPath, kind, soundMode } of tracks) {
        const existing = store.tracks[url] || {};
        if (existing.folder === folder && (existing.subfolder || '') === (subfolder || '') &&
            existing.originalName === originalName && (!nativeUploadPath || existing.nativeUploadPath === nativeUploadPath) &&
            (!kind || existing.kind === kind) && (!soundMode || existing.soundMode === soundMode)) continue;
        store.tracks[url] = {
            ...(nativeUploadPath ? { title: originalName.replace(/\.[^.]+$/, ''), nativeUploadPath } : {}),
            ...existing,
            ...(kind ? { kind } : {}),
            ...(soundMode ? { soundMode } : {}),
            folder,
            subfolder: subfolder ?? existing.subfolder ?? '',
            originalName: originalName || existing.originalName,
        };
        if (!existing.folder) added++;
        if (store.folders[folder]) store.folders[folder].lastSyncedAt = new Date().toISOString();
        changed = true;
    }
    if (!changed) return 0;
    scheduleSave();
    if (notify) audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
    return added;
}
