// Background changes are observed on the background element, without polling the chat DOM.
import { getContext, extension_settings } from '../../../../extensions.js';
import { eventSource, event_types, saveSettingsDebounced } from '../../../../../script.js';
import { getAmbientPaths, trackLibrary, audioEvents } from './state.js';
import { isStoreWritable, markDirty } from './dataStore.js';
import {
    ambientState, notifyAmbience, resumeAmbience, reportAmbientSaveBlocked,
} from './ambience.js';

export function backgroundIdentity(value) {
    let path = String(value || '').trim().replace(/^url\(["']?|["']?\)$/g, '');
    if (!path || /^(data:|blob:|none$)/i.test(path)) return { key: '', label: '' };
    path = path.split(/[?#]/)[0].replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
    try { path = decodeURIComponent(path); } catch { /* Retain the original URL. */ }
    return { key: path, label: path.split('/').pop().replace(/\.[^.]+$/, '') };
}

function stem(path) {
    return backgroundIdentity(path).label.toLowerCase().replace(/[\s_-]+/g, '-');
}

export function findSceneAmbience(key, paths = getAmbientPaths()) {
    if (!key) return null;
    const linked = paths.find(path => trackLibrary.metadata[path]?.ambientBackgrounds?.includes(key));
    if (linked) return linked;
    // Existing Dynamic Audio assets still work without having to create links.
    const name = stem(key);
    return paths.find(path => stem(path) === name) || null;
}

export function refreshAmbientScene(play = true) {
    const bg = document.getElementById('bg1');
    const value = getContext().chatMetadata?.custom_background ||
        bg?.style.backgroundImage || (bg ? getComputedStyle(bg).backgroundImage : '');
    const { key, label } = backgroundIdentity(value);
    const sceneTrack = findSceneAmbience(key);
    const changed = ambientState.background !== key || ambientState.sceneTrack !== sceneTrack;
    Object.assign(ambientState, { background: key, backgroundLabel: label, sceneTrack });
    if (changed) {
        ambientState.error = '';
        if (play && extension_settings.audio.ambient_follow_background) resumeAmbience();
        notifyAmbience();
    }
}

export function followAmbientBackground(enabled) {
    extension_settings.audio.ambient_follow_background = enabled;
    if (enabled) extension_settings.audio.keyword_ambient_enabled = false;
    saveSettingsDebounced();
    refreshAmbientScene(false);
    resumeAmbience();
    notifyAmbience();
    audioEvents.dispatchEvent(new CustomEvent('keywordChannelsChanged'));
}

export function linkAmbientBackground(path) {
    if (!isStoreWritable()) { reportAmbientSaveBlocked(); return; }
    const key = ambientState.background;
    if (!key) return;
    // One explicit sound per background; a sound can serve many backgrounds.
    for (const meta of Object.values(trackLibrary.metadata)) {
        if (meta.ambientBackgrounds?.includes(key)) {
            meta.ambientBackgrounds = meta.ambientBackgrounds.filter(item => item !== key);
        }
    }
    if (path) {
        const meta = trackLibrary.metadata[path] ||= {};
        meta.ambientBackgrounds = [...(meta.ambientBackgrounds || []), key];
    }
    markDirty();
    audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
    refreshAmbientScene();
}

export function initAmbientScene() {
    let timer;
    const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(refreshAmbientScene, 80);
    };
    const background = document.getElementById('bg1');
    const observer = background && new MutationObserver(schedule);
    observer?.observe(background, { attributes: true, attributeFilter: ['style'] });
    eventSource.on(event_types.CHAT_CHANGED, schedule);
    audioEvents.addEventListener('tracksScanned', refreshAmbientScene);
    audioEvents.addEventListener('trackListChanged', refreshAmbientScene);
    window.addEventListener('pagehide', () => { observer?.disconnect(); clearTimeout(timer); }, { once: true });
    refreshAmbientScene(false);
    resumeAmbience();
}
