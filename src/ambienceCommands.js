import { extension_settings } from '../../../../extensions.js';
import { getAmbientPaths } from './state.js';
import { ambientTitle, ambientState, selectAmbience, setAmbienceEnabled, setAmbientVolume } from './ambience.js';
import { followAmbientBackground } from './ambienceScene.js';
import { openAudioModal, switchTab } from './audioModal.js';

export function handleAmbientCommand(args, value) {
    if (args.volume !== undefined) setAmbientVolume(args.volume);
    const action = (value || '').trim().toLowerCase();
    if (['on', 'play', 'resume'].includes(action)) {
        setAmbienceEnabled(true);
        return 'Ambience enabled';
    }
    if (['off', 'pause', 'stop'].includes(action)) {
        setAmbienceEnabled(false);
        return 'Ambience paused';
    }
    if (action === 'auto' || action === 'manual') {
        followAmbientBackground(action === 'auto');
        return `Ambience selection: ${action}`;
    }
    if (action === 'library' || action === 'open') {
        openAudioModal();
        switchTab('sounds');
        return 'Opened Sounds';
    }
    if (action === 'status' || !action) {
        const s = extension_settings.audio;
        return `${s.ambient_enabled ? 'Enabled' : 'Paused'} · ${s.ambient_volume}% · ${s.ambient_follow_background ? 'Follows background' : 'Manual'} · ${ambientTitle(s.ambient_follow_background ? ambientState.sceneTrack : s.ambient_selected)}`;
    }
    const paths = getAmbientPaths();
    const exact = paths.filter(path => path.toLowerCase() === action || ambientTitle(path).toLowerCase() === action);
    const matches = exact.length ? exact : paths.filter(path => ambientTitle(path).toLowerCase().includes(action));
    if (matches.length !== 1) return matches.length ? 'More than one sound matches. Use its full name or select it in Sounds.' : 'No matching sound found.';
    selectAmbience(matches[0]);
    return `Playing ambience: ${ambientTitle(matches[0])}`;
}
