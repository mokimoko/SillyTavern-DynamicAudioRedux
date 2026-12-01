/*
 * State — shared constants, mutable state, and event bus
 * Foundation module. Imports nothing from internal modules.
 */

import { extension_settings } from '../../../../extensions.js';

export const MODULE_NAME = 'Audio';
export const DEBUG_PREFIX = '<Audio Module>';
export const UPDATE_INTERVAL = 1000;
export const COMMAND_NAME = 'd-audio';

// Default emotion tags - matches SillyTavern character expressions
export const EMOTION_TAGS = [
    'admiration', 'amusement', 'anger', 'annoyance', 'approval',
    'caring', 'confusion', 'curiosity', 'desire', 'disappointment',
    'disapproval', 'disgust', 'embarrassment', 'excitement', 'fear',
    'gratitude', 'grief', 'joy', 'love', 'nervousness',
    'optimism', 'pride', 'realization', 'relief', 'remorse',
    'sadness', 'surprise', 'neutral',
];

// Default settings (deep-copied per-key on first load by loadSettings)
export const defaultSettings = {
    enabled: false,
    mode: 'instrumental',

    bgm_volume: 50,
    bgm_muted: false,
    ambient_volume: 50,
    ambient_muted: false,
    ambient_enabled: false,
    ambient_follow_background: false,
    ambient_selected: null,
    keyword_music_enabled: false,
    keyword_ambient_enabled: false,
    effects_enabled: false,
    effects_volume: 50,
    effects_muted: false,

    emotion_detection: true,
    instrumental_only: true,
    instrumental_include_global: true,
    songs_emotion_filter: 'all',
    songs_include_global: true,
    cooldown: 30,
    loop_single: false,
    shuffle: false,

    miniplayer_enabled: false,
    miniplayer_x: null,               // free-form X coord in px (null = use default bottom-right)
    miniplayer_y: null,               // free-form Y coord in px (null = use default bottom-right)
    miniplayer_snap_to_edges: true,

    show_global_tracks: true,
    show_only_current_character: false,

    debug_mode: false,

    // active_playlist is UI/selection state — stays in settings.
    // playlists + character_defaults moved to user/files/dar_library.json
    // (see src/dataStore.js). dataStore hydrates them onto
    // extension_settings.audio at boot so existing read sites keep working.
    active_playlist: null,

    // Playlist-from-Chat — persisted AI suggestion track count (10 / 15 / 20).
    playlist_from_chat_ai_count: 15,
};

// Track Library — central storage for all discovered tracks.
// Mutated via property access from any module.
export const trackLibrary = {
    global: [],      // Tracks from /assets/bgm/
    character: {},   // Tracks from /characters/<name>/bgm/
    imported: [],    // Tracks from /user/files/<folder>/ (registered via folder import)
    ambient: [],     // Scene loops discovered in /assets/ambient/
    metadata: {},    // Track metadata (tags, titles, etc) — keyed by URL; populated by dataStore
};

/**
 * Return every track URL across global, character, and imported sources.
 * Centralizes the "give me everything" idiom that several modules used to
 * spell out as [...trackLibrary.global, ...Object.values(character).flat()].
 */
export function getAllTrackPaths(library = trackLibrary) {
    return getAllAudioPaths(library).filter(path => !isAmbientTrack(path, library));
}

const ambientLookups = new WeakMap();
export function isAmbientTrack(path, library = trackLibrary) {
    if (library.metadata[path]?.kind === 'ambient') return true;
    const paths = library.ambient;
    if (!paths?.length) return false;
    let cached = ambientLookups.get(library);
    if (!cached || cached.paths !== paths || cached.size !== paths.length) {
        cached = { paths, size: paths.length, set: new Set(paths) };
        ambientLookups.set(library, cached);
    }
    return cached.set.has(path);
}

export function getAllAudioPaths(library = trackLibrary) {
    return [...new Set([
        ...library.global,
        ...Object.values(library.character).flat(),
        ...(library.imported || []),
        ...(library.ambient || []),
    ])];
}

export function getSoundPaths() {
    return [...new Set([
        ...trackLibrary.ambient,
        ...Object.entries(trackLibrary.metadata).filter(([, meta]) => meta.kind === 'ambient')
            .map(([path]) => path),
    ])];
}

export function isEffectTrack(path) {
    return isAmbientTrack(path) && trackLibrary.metadata[path]?.soundMode === 'once';
}

export function getAmbientPaths() {
    return getSoundPaths().filter(path => !isEffectTrack(path));
}

// Imported folders are user-curated and stay available when global BGM is off.
export function getSourceTrackPaths(characterName = null, includeGlobal = true, library = trackLibrary) {
    const characterTracks = characterName
        ? (library.character[characterName] || [])
        : Object.values(library.character).flat();
    return [...new Set([
        ...(library.imported || []),
        ...characterTracks,
        ...(includeGlobal ? library.global : []),
    ])].filter(path => !isAmbientTrack(path, library));
}

// Playback / selection state — mutated via property access.
// Using a single object so all modules see the same live values.
export const playbackState = {
    currentTrack: null,
    userPaused: false,
    ruleMusic: null,
    previousTrack: null,
    currentEmotion: 'neutral',
    playQueue: [],
    queueIndex: -1,         // current position in playQueue; -1 = queue inactive
    cooldownTimer: 0,
    lastSkipDirection: 'forward',
    isSeeking: false,
    lastCharacterName: null,
    selectedTracks: new Set(),
    lastSelectedIndex: -1,
};

/**
 * @returns {boolean} true when a user-initiated queue is active.
 */
export function isQueueActive() {
    return playbackState.playQueue.length > 0 && playbackState.queueIndex >= 0;
}

// Event bus — cross-module notifications without circular imports.
// Dispatched events:
//   'tracksScanned'       — after scanTracks completes (trackLibrary populated)
//   'trackListChanged'    — anything affecting visible track list/highlight
//   'nowPlayingChanged'   — after playTrack succeeds (detail: { trackPath })
//   'playlistsChanged'    — after playlist CRUD
//   'queueChanged'        — after queue add/remove/clear
//   'modeChanged'         — after mode toggle (detail: { mode })
//   'miniplayerVisibilityChanged' — after enable/disable
export const audioEvents = new EventTarget();

// Global debug logging
export function debugLog(msg) {
    if (extension_settings.audio && extension_settings.audio.debug_mode) {
        console.log(DEBUG_PREFIX, msg);
    }
}

// Debug-gated error logging. Use for failures the user already sees via a
// toast/status message, so the console stays clean unless debug_mode is on.
// Genuine, user-invisible failures should still call console.error directly.
export function debugError(...args) {
    if (extension_settings.audio && extension_settings.audio.debug_mode) {
        console.error(DEBUG_PREFIX, ...args);
    }
}
