// A single reusable one-shot voice keeps effects separate and bounds concurrent audio work.
import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { audioEvents } from './state.js';

export const effectState = { currentTrack: null, loading: false, error: '' };
let audio = null;
let request = 0;
export function notifyEffects() { audioEvents.dispatchEvent(new CustomEvent('effectsChanged')); }
export function getEffectAudio() { return audio; }

export function initEffects(element) {
    audio = element;
    audio.loop = false;
    audio.volume = (extension_settings.audio.effects_volume ?? 50) / 100;
    audio.muted = !!extension_settings.audio.effects_muted;
    audio.addEventListener('ended', () => { effectState.currentTrack = null; notifyEffects(); });
    audio.addEventListener('error', () => {
        if (!effectState.currentTrack) return;
        stopEffects();
        effectState.error = 'Could not play this effect. Check the audio file.';
        notifyEffects();
    });
}

export function stopEffects() {
    request++;
    audio?.pause();
    audio?.removeAttribute('src');
    audio?.load();
    effectState.currentTrack = null;
    effectState.loading = false;
    notifyEffects();
}

export async function playEffect(path, { preview = false } = {}) {
    if (!audio || !path || (!preview && !extension_settings.audio.effects_enabled)) return false;
    // Automatic effects never cut off a preceding effect or build up a delayed queue.
    if (!preview && (effectState.loading || (effectState.currentTrack && !audio.paused))) return false;
    if (preview) stopEffects();
    const token = ++request;
    Object.assign(effectState, { currentTrack: path, loading: true, error: '' });
    try { audio.src = encodeURI(decodeURI(path)); } catch { audio.src = path; }
    audio.currentTime = 0;
    notifyEffects();
    try {
        await audio.play();
        if (token !== request) return false;
        effectState.loading = false;
        notifyEffects();
        return true;
    } catch (error) {
        if (token !== request) return false;
        effectState.currentTrack = null;
        effectState.loading = false;
        effectState.error = error.name === 'NotAllowedError' ? 'Preview an effect to allow playback.'
            : error.name === 'AbortError' ? '' : 'Could not play this effect. Check the audio file.';
        notifyEffects();
        return false;
    }
}

export function setEffectsEnabled(enabled) {
    extension_settings.audio.effects_enabled = enabled;
    if (!enabled) stopEffects();
    saveSettingsDebounced();
    notifyEffects();
}

export function setEffectsVolume(value) {
    const s = extension_settings.audio;
    s.effects_volume = Math.max(0, Math.min(100, Number(value) || 0));
    if (s.effects_volume > 0) s.effects_muted = false;
    if (audio) { audio.volume = s.effects_volume / 100; audio.muted = !!s.effects_muted; }
    saveSettingsDebounced();
    notifyEffects();
}

export function toggleEffectsMute() {
    const s = extension_settings.audio;
    s.effects_muted = !s.effects_muted;
    if (audio) audio.muted = !!s.effects_muted;
    saveSettingsDebounced();
    notifyEffects();
}
