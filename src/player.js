/*
 * Player — track selection, playback, transport controls.
 * Dispatches 'nowPlayingChanged' after a successful play.
 */

import { getContext, extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';

import {
    DEBUG_PREFIX,
    trackLibrary,
    playbackState,
    audioEvents,
    debugLog,
    isQueueActive,
    getSourceTrackPaths,
    isAmbientTrack,
} from './state.js';
import { darToast } from './ui.js';

export function filterTracksByTags(tags, characterName = null, includeGlobal = true) {
    return getSourceTrackPaths(characterName, includeGlobal).filter(path => {
        const metadata = trackLibrary.metadata[path];
        return metadata?.tags && tags.every(tag => metadata.tags.includes(tag));
    });
}

// Keep the legacy skip argument for callers; every selection honors shuffle.
export function selectTrack(_skipForward = false, excludedTracks = new Set()) {
    const settings = extension_settings.audio;
    const characterName = getContext().name2;
    let candidates = [];
    const rule = settings.keyword_music_enabled && playbackState.ruleMusic;
    if (rule?.action === 'stopMusic') return null;
    if (rule?.action === 'track') {
        return !excludedTracks.has(rule.target) && !isAmbientTrack(rule.target) ? rule.target : null;
    }

    if (settings.mode === 'instrumental') {
        const tags = ['instrumental'];
        const includeGlobal = settings.instrumental_include_global !== false;
        if (settings.emotion_detection) tags.push(playbackState.currentEmotion);
        candidates = filterTracksByTags(tags, characterName, includeGlobal);
        if (candidates.length === 0) {
            candidates = filterTracksByTags(['instrumental'], characterName, includeGlobal);
        }
    } else if (settings.mode === 'songs') {
        const emotionFilter = settings.songs_emotion_filter;
        const includeGlobal = settings.songs_include_global !== false;
        candidates = emotionFilter && emotionFilter !== 'all'
            ? filterTracksByTags([emotionFilter], characterName, includeGlobal)
            : getSourceTrackPaths(characterName, includeGlobal);
    } else if (settings.mode === 'playlist') {
        const playlist = settings.playlists?.[settings.active_playlist];
        if (playlist?.type === 'manual') {
            candidates = playlist.tracks || [];
        } else if (playlist?.type === 'smart') {
            const tags = [...(playlist.tags || [])];
            if (playlist.emotion_mode === 'auto') tags.push(playbackState.currentEmotion);
            else if (playlist.emotion_mode === 'manual' && playlist.emotion_override) {
                tags.push(playlist.emotion_override);
            }
            candidates = filterTracksByTags(tags, characterName, playlist.include_global !== false);
        }
    }

    candidates = [...new Set(candidates)].filter(path => !isAmbientTrack(path));
    if (candidates.length === 0) return null;

    if (settings.shuffle) {
        const available = candidates.filter(path => !excludedTracks.has(path));
        const alternatives = available.filter(path => path !== playbackState.currentTrack);
        const pool = alternatives.length ? alternatives : available;
        if (!pool.length) return null;
        return pool[Math.floor(Math.random() * pool.length)];
    }
    const currentIndex = candidates.indexOf(playbackState.currentTrack);
    for (let offset = 1; offset <= candidates.length; offset++) {
        const path = candidates[(currentIndex + offset) % candidates.length];
        if (!excludedTracks.has(path)) return path;
    }
    return null;
}

let playRequest = 0;
const MAX_PLAY_ATTEMPTS = 10;

function nextRecoveryTrack(attempted) {
    if (isQueueActive()) {
        while (++playbackState.queueIndex < playbackState.playQueue.length) {
            const path = playbackState.playQueue[playbackState.queueIndex];
            if (!attempted.has(path) && !isAmbientTrack(path)) {
                audioEvents.dispatchEvent(new CustomEvent('queueChanged'));
                return path;
            }
        }
        clearQueue();
    }
    return selectTrack(true, attempted);
}

export function clearMusicRuleSelection() {
    playbackState.ruleMusic = null;
    if (extension_settings.audio.keyword_music_enabled) {
        extension_settings.audio.keyword_music_enabled = false;
        saveSettingsDebounced();
        audioEvents.dispatchEvent(new CustomEvent('keywordChannelsChanged'));
        audioEvents.dispatchEvent(new CustomEvent('modeChanged'));
    }
}

export function pauseMusic() {
    playRequest++;
    $('#audio_bgm')[0]?.pause();
}

export async function playTrack(trackPath, { automatic = false } = {}) {
    if (!trackPath || isAmbientTrack(trackPath)) return false;
    const audio = $('#audio_bgm')[0];
    if (!audio) return false;
    if (!automatic) clearMusicRuleSelection();

    playbackState.userPaused = false;
    const request = ++playRequest;
    const previous = playbackState.currentTrack;
    const attempted = new Set();
    while (trackPath && attempted.size < MAX_PLAY_ATTEMPTS) {
        attempted.add(trackPath);
        playbackState.currentTrack = trackPath;
        // Paths can arrive raw or already encoded from folder import.
        try { audio.src = encodeURI(decodeURI(trackPath)); }
        catch { audio.src = trackPath; }
        audio.volume = extension_settings.audio.bgm_volume * 0.01;
        audio.loop = extension_settings.audio.loop_single;

        try {
            await audio.play();
            if (request !== playRequest) return false;
            if (previous && previous !== trackPath) playbackState.previousTrack = previous;
            audioEvents.dispatchEvent(new CustomEvent('nowPlayingChanged', { detail: { trackPath } }));
            return true;
        } catch (error) {
            // A newer selection owns the element. Its playback must survive an
            // older play promise rejecting after the source was changed.
            if (request !== playRequest) return false;
            if (error.name === 'AbortError') return false;
            if (error.name === 'NotAllowedError') {
                darToast.info('Press Play to allow audio playback.');
                return false;
            }
            console.error(DEBUG_PREFIX, 'Error playing track:', error);
            if (!extension_settings.audio.enabled || attempted.size >= MAX_PLAY_ATTEMPTS) break;
            trackPath = nextRecoveryTrack(attempted);
        }
    }

    audio.pause();
    playbackState.currentTrack = null;
    audioEvents.dispatchEvent(new CustomEvent('nowPlayingChanged', { detail: { trackPath: null } }));
    darToast.error('Playback stopped after failed tracks. Choose a track to try again.');
    return false;
}

export function formatTime(seconds) {
    if (!isFinite(seconds)) return '0:00';

    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ----- Transport-control handlers (used by miniplayer, slash commands, audio modal) -----

/**
 * Advance to the next track, respecting the queue if active.
 * Called by onSkipTrack + the ended handler in index.js.
 * @returns {boolean} true if a track was played.
 */
export function advanceToNextTrack() {
    if (isQueueActive()) {
        let nextIndex = playbackState.queueIndex + 1;
        while (nextIndex < playbackState.playQueue.length && isAmbientTrack(playbackState.playQueue[nextIndex])) nextIndex++;
        if (nextIndex < playbackState.playQueue.length) {
            playbackState.queueIndex = nextIndex;
            playTrack(playbackState.playQueue[nextIndex], { automatic: true });
            return true;
        }
        // Queue exhausted — clear and fall through to mode-based selection
        clearQueue();
    }
    const track = selectTrack(true);
    if (track) {
        playTrack(track, { automatic: true });
        return true;
    }
    return false;
}

export function onSkipTrack() {
    if (advanceToNextTrack()) {
        playbackState.cooldownTimer = extension_settings.audio.cooldown * 1000;
    }
}

export function onPreviousTrack() {
    if (isQueueActive() && playbackState.queueIndex > 0) {
        let previous = playbackState.queueIndex - 1;
        while (previous >= 0 && isAmbientTrack(playbackState.playQueue[previous])) previous--;
        if (previous >= 0) {
            playbackState.queueIndex = previous;
            playTrack(playbackState.playQueue[previous]);
            return;
        }
    }
    // Non-queue fallback: swap with previous track
    if (playbackState.previousTrack) {
        const temp = playbackState.currentTrack;
        playTrack(playbackState.previousTrack);
        playbackState.previousTrack = temp;
    }
}

// ----- Queue management -----

/**
 * Append tracks to the play queue. If the queue was empty, initializes
 * queueIndex to 0. Does NOT auto-play — callers handle that.
 * @param {string[]} paths - Track paths to add.
 * @returns {boolean} true if the queue was just initialized (was empty before).
 */
export function addToQueue(paths) {
    paths = paths?.filter(path => !isAmbientTrack(path));
    if (!paths || paths.length === 0) return false;
    const wasEmpty = playbackState.playQueue.length === 0;
    playbackState.playQueue.push(...paths);

    if (wasEmpty) {
        playbackState.queueIndex = 0;
    }

    audioEvents.dispatchEvent(new CustomEvent('queueChanged'));
    debugLog(`Added ${paths.length} tracks to queue (total: ${playbackState.playQueue.length})`);
    return wasEmpty;
}

/**
 * Remove a single track from the queue by index.
 * Adjusts queueIndex to keep the "current" position correct.
 */
export function removeFromQueue(index) {
    if (index < 0 || index >= playbackState.playQueue.length) return;

    const wasCurrentTrack = index === playbackState.queueIndex;
    playbackState.playQueue.splice(index, 1);

    if (playbackState.playQueue.length === 0) {
        playbackState.queueIndex = -1;
    } else if (index < playbackState.queueIndex) {
        // Removed a track before the current — shift index back
        playbackState.queueIndex--;
    } else if (wasCurrentTrack && playbackState.queueIndex >= playbackState.playQueue.length) {
        // Removed the last item while it was current — clamp to end
        playbackState.queueIndex = playbackState.playQueue.length - 1;
    }

    audioEvents.dispatchEvent(new CustomEvent('queueChanged'));
    debugLog(`Removed queue track at index ${index} (remaining: ${playbackState.playQueue.length})`);
}

/**
 * Clear the queue entirely.
 */
export function clearQueue() {
    playbackState.playQueue = [];
    playbackState.queueIndex = -1;
    audioEvents.dispatchEvent(new CustomEvent('queueChanged'));
    debugLog('Queue cleared');
}

/**
 * Jump to a specific position in the queue and play it.
 */
export function playQueueTrack(index) {
    if (index < 0 || index >= playbackState.playQueue.length) return;
    playbackState.queueIndex = index;
    playTrack(playbackState.playQueue[index]);
}
