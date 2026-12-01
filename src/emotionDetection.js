/*
 * Emotion Detection — reads character sprite expression and drives auto-switch.
 * moduleWorker is registered on a ModuleWorkerWrapper interval from index.js.
 */

import { getContext, extension_settings } from '../../../../extensions.js';

import {
    audioEvents,
    UPDATE_INTERVAL,
    EMOTION_TAGS,
    playbackState,
    debugLog,
    isQueueActive,
} from './state.js';
import { scanCharacterTracks } from './scanner.js';
import { selectTrack, playTrack } from './player.js';
import { updateMiniplayerProgress } from './miniplayer.js';

const emotionMap = {
    'happy': 'joy',
    'sad': 'sadness',
    'angry': 'anger',
    'scared': 'fear',
    'surprised': 'surprise',
    'disgusted': 'disgust',
    'loving': 'love',
    'excited': 'excitement',
    'nervous': 'nervousness',
    'embarrassed': 'embarrassment',
    'proud': 'pride',
    'grateful': 'gratitude',
    'curious': 'curiosity',
    'confused': 'confusion',
    'disappointed': 'disappointment',
    'relieved': 'relief',
    'annoyed': 'annoyance',
    'amused': 'amusement',
    'caring': 'caring',
    'approving': 'approval',
    'disapproving': 'disapproval',
    'optimistic': 'optimism',
    'remorseful': 'remorse',
};

let pendingEmotion = null;

export function detectEmotion(context = getContext()) {
    let image = document.getElementById('expression-image');
    if (context.groupId && document.querySelector('#visual-novel-wrapper .expression-holder[data-avatar]')) {
        const speaker = context.chat?.findLast(message => !message.is_user && !message.is_system);
        const character = speaker && !speaker.original_avatar && context.characters?.find(c =>
            speaker.force_avatar?.includes(encodeURIComponent(c.avatar)) || c.name === speaker.name);
        const avatar = speaker?.original_avatar || character?.avatar;
        image = avatar ? document.querySelector(
            `#visual-novel-wrapper .expression-holder[data-avatar="${CSS.escape(avatar)}"] img`) : null;
    }
    const src = image?.getAttribute('src');
    if (!src) return 'neutral';
    const label = image.getAttribute('data-expression') ||
        src.split(/[?#]/)[0].split('/').pop().replace(/\.[^.]+$/, '');
    const name = label.toLowerCase();
    return EMOTION_TAGS.includes(name) ? name : emotionMap[name] || 'neutral';
}

export async function moduleWorker() {
    if (!extension_settings.audio.enabled) return;

    // Check if character changed and auto-rescan
    const context = getContext();
    const currentCharacter = context.name2;
    if (currentCharacter !== playbackState.lastCharacterName) {
        debugLog(`Character changed to: ${currentCharacter} - Auto-rescanning tracks...`);
        pendingEmotion = null;
        await scanCharacterTracks(currentCharacter);
    }

    if (playbackState.cooldownTimer > 0) {
        playbackState.cooldownTimer -= UPDATE_INTERVAL;
    }

    // Update miniplayer progress display (modal subscribes to audio
    // timeupdate directly, so no need to push to it from here)
    if (extension_settings.audio.miniplayer_enabled) updateMiniplayerProgress();

    const newEmotion = detectEmotion(context);
    if (newEmotion !== playbackState.currentEmotion) {
        playbackState.currentEmotion = newEmotion;
        pendingEmotion = newEmotion;
        audioEvents.dispatchEvent(new CustomEvent('emotionChanged'));
    }
    if (extension_settings.audio.keyword_music_enabled || !extension_settings.audio.emotion_detection || isQueueActive() ||
        extension_settings.audio.loop_single || playbackState.userPaused) {
        pendingEmotion = null;
        return;
    }
    if (pendingEmotion === null || playbackState.cooldownTimer > 0) return;
    pendingEmotion = null;
    const track = selectTrack();
    if (track && track !== playbackState.currentTrack && await playTrack(track, { automatic: true })) {
        playbackState.cooldownTimer = extension_settings.audio.cooldown * 1000;
    }
}
