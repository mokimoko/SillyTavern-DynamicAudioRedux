// The scene-loop channel is independent of music transport and emotion switching.
import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { audioEvents, trackLibrary } from './state.js';
import { darToast } from './ui.js';

export const ambientState = {
    currentTrack: null, sceneTrack: null, background: '', backgroundLabel: '',
    loading: false, error: '',
};
let audio = null;
let request = 0;

export function notifyAmbience() {
    audioEvents.dispatchEvent(new CustomEvent('ambienceChanged'));
}

export function getAmbientAudio() { return audio; }

export function ambientTitle(path) {
    if (!path) return 'No ambience selected';
    let name = trackLibrary.metadata[path]?.title || path.split('/').pop().replace(/\.[^.]+$/, '');
    try { name = decodeURIComponent(name); } catch { /* Keep malformed filenames readable. */ }
    return name;
}

export function initAmbience(element) {
    audio = element;
    audio.loop = true;
    audio.volume = Math.max(0, Math.min(100, Number(extension_settings.audio.ambient_volume) || 0)) / 100;
    audio.muted = !!extension_settings.audio.ambient_muted;
    for (const name of ['play', 'pause', 'volumechange']) audio.addEventListener(name, notifyAmbience);
    audio.addEventListener('error', () => {
        if (!ambientState.currentTrack) return;
        request++;
        ambientState.loading = false;
        ambientState.error = 'Could not play this sound. Choose another file or try Play again.';
        audio.pause();
        notifyAmbience();
    });
}

export function pauseAmbience(clear = false) {
    request++;
    ambientState.loading = false;
    audio?.pause();
    if (clear) {
        ambientState.currentTrack = null;
        audio?.removeAttribute('src');
        audio?.load();
    }
    notifyAmbience();
}

export async function playAmbience(path) {
    if (!audio || !path || !extension_settings.audio.ambient_enabled) return false;
    const token = ++request;
    const changed = ambientState.currentTrack !== path;
    ambientState.currentTrack = path;
    ambientState.loading = true;
    ambientState.error = '';
    if (changed || !audio.getAttribute('src')) {
        try { audio.src = encodeURI(decodeURI(path)); } catch { audio.src = path; }
    }
    notifyAmbience();
    try {
        await audio.play();
        if (token !== request) return false;
        ambientState.loading = false;
        notifyAmbience();
        return true;
    } catch (error) {
        if (token !== request) return false;
        ambientState.loading = false;
        if (error.name !== 'AbortError') {
            ambientState.error = error.name === 'NotAllowedError'
                ? 'Press Play to allow ambience playback.'
                : 'Could not play this sound. Choose another file or try Play again.';
        }
        notifyAmbience();
        return false;
    }
}

export function stopAmbience() {
    extension_settings.audio.ambient_enabled = false;
    saveSettingsDebounced();
    ambientState.error = '';
    pauseAmbience(true);
}

export function resumeAmbience() {
    const s = extension_settings.audio;
    const path = s.ambient_follow_background ? ambientState.sceneTrack : s.ambient_selected;
    if (!s.ambient_enabled || !path) {
        pauseAmbience(!path);
        return Promise.resolve(false);
    }
    if (ambientState.currentTrack === path && !audio?.paused) return Promise.resolve(true);
    return playAmbience(path);
}

export function setAmbienceEnabled(enabled) {
    extension_settings.audio.ambient_enabled = enabled;
    saveSettingsDebounced();
    return resumeAmbience();
}

export function selectAmbience(path) {
    Object.assign(extension_settings.audio, {
        ambient_selected: path, ambient_enabled: true, ambient_follow_background: false,
        keyword_ambient_enabled: false,
    });
    saveSettingsDebounced();
    audioEvents.dispatchEvent(new CustomEvent('keywordChannelsChanged'));
    return playAmbience(path);
}

export function setAmbientVolume(value) {
    const volume = Math.max(0, Math.min(100, Number(value) || 0));
    extension_settings.audio.ambient_volume = volume;
    if (volume > 0) extension_settings.audio.ambient_muted = false;
    if (audio) {
        audio.volume = volume / 100;
        audio.muted = !!extension_settings.audio.ambient_muted;
    }
    saveSettingsDebounced();
    notifyAmbience();
}

export function toggleAmbientMute() {
    extension_settings.audio.ambient_muted = !extension_settings.audio.ambient_muted;
    if (audio) audio.muted = !!extension_settings.audio.ambient_muted;
    saveSettingsDebounced();
    notifyAmbience();
}

export function reportAmbientSaveBlocked() {
    darToast.error('Restore the audio library before changing your sounds or background links.');
}
