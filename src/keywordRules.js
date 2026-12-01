import { extension_settings, getContext } from '../../../../extensions.js';
import { eventSource, event_types, saveSettingsDebounced } from '../../../../../script.js';
import { audioEvents, playbackState, getAllTrackPaths, getSoundPaths, isEffectTrack } from './state.js';
import { getStore } from './dataStore.js';
import { clearQueue, pauseMusic, playTrack, selectTrack } from './player.js';
import { ambientState, getAmbientAudio, playAmbience, pauseAmbience, notifyAmbience } from './ambience.js';
import { playEffect, stopEffects, setEffectsEnabled } from './effects.js';
import { compileRule, matchesRule, prepareKeywordText } from './keywordMatching.js';
import { updateMiniplayerVisibility } from './miniplayer.js';

export const keywordState = { lastMatch: '', error: '' };
let compiled = null;
let targets = null;
let epoch = 0;
const seen = new Map();
const lastFired = new Map();
const channelRequests = { music: 0, ambient: 0, effects: 0 };

export function currentChatKey(context = getContext()) {
    const chatId = context.chatId ?? context.getCurrentChatId?.();
    if (chatId === undefined || chatId === null || chatId === '') return '';
    const owner = context.groupId ?? context.characters?.[context.characterId]?.avatar ?? context.name2 ?? '';
    return JSON.stringify([String(owner), String(chatId)]);
}

function notify() { audioEvents.dispatchEvent(new CustomEvent('keywordStatusChanged')); }

export function invalidateKeywordRules() {
    compiled = null;
    targets = null;
    lastFired.clear();
}

function readyRules() {
    if (!compiled) {
        compiled = getStore().keywordRules.map(compileRule).filter(Boolean);
        const sounds = getSoundPaths();
        targets = {
            track: new Set(getAllTrackPaths()),
            ambient: new Set(sounds.filter(path => !isEffectTrack(path))),
            effect: new Set(sounds.filter(isEffectTrack)),
        };
    }
    return compiled;
}

function validTarget(rule) {
    if (rule.action === 'playlist') return !!extension_settings.audio.playlists?.[rule.target];
    return rule.action.startsWith('stop') || !!targets[rule.action]?.has(rule.target);
}

export function setKeywordChannel(channel, enabled) {
    const s = extension_settings.audio;
    channelRequests[channel]++;
    if (channel === 'music') {
        s.keyword_music_enabled = enabled;
        playbackState.ruleMusic = null;
        if (enabled) { s.enabled = true; playbackState.userPaused = false; }
        updateMiniplayerVisibility();
    } else if (channel === 'ambient') {
        s.keyword_ambient_enabled = enabled;
        if (enabled) { s.ambient_enabled = true; s.ambient_follow_background = false; }
        notifyAmbience();
    } else if (channel === 'effects') setEffectsEnabled(enabled);
    saveSettingsDebounced();
    audioEvents.dispatchEvent(new CustomEvent('keywordChannelsChanged'));
    audioEvents.dispatchEvent(new CustomEvent('modeChanged'));
}

function channelEnabled(channel) {
    const s = extension_settings.audio;
    if (channel === 'music') return s.keyword_music_enabled && s.enabled && !playbackState.userPaused;
    if (channel === 'ambient') return s.keyword_ambient_enabled && s.ambient_enabled;
    return s.effects_enabled;
}

async function runRule(rule, channel) {
    const s = extension_settings.audio;
    if (channel === 'effects') return playEffect(rule.target);
    if (channel === 'ambient') {
        if (rule.action === 'stopAmbient') {
            s.ambient_selected = null;
            pauseAmbience(true);
        } else {
            s.ambient_selected = rule.target;
            if (ambientState.currentTrack !== rule.target || getAmbientAudio()?.paused) {
                const success = await playAmbience(rule.target);
                if (!success) return false;
            }
        }
        saveSettingsDebounced();
        return !ambientState.error;
    }
    const previous = playbackState.ruleMusic;
    const previousMode = s.mode, previousPlaylist = s.active_playlist;
    if (rule.action === 'stopMusic') {
        playbackState.ruleMusic = { action: rule.action };
        pauseMusic();
        audioEvents.dispatchEvent(new CustomEvent('modeChanged'));
        return true;
    }
    if (rule.action === 'playlist') {
        s.mode = 'playlist';
        s.active_playlist = rule.target;
    }
    playbackState.ruleMusic = { action: rule.action, target: rule.target };
    const audio = $('#audio_bgm')[0];
    // Repeated mentions leave the current selection and playback position alone.
    if (previous?.action === rule.action && previous?.target === rule.target && audio && !audio.paused) return true;
    const target = rule.action === 'track' ? rule.target : selectTrack();
    if (!target) {
        playbackState.ruleMusic = previous;
        s.mode = previousMode; s.active_playlist = previousPlaylist;
        return false;
    }
    clearQueue();
    saveSettingsDebounced();
    audioEvents.dispatchEvent(new CustomEvent('modeChanged'));
    if (playbackState.currentTrack === target && audio && !audio.paused) return true;
    return playTrack(target, { automatic: true });
}

// Called only for newly rendered character replies; no history scan or streaming-token observer.
export async function processKeywordMessage(messageId, type) {
    const context = getContext();
    const id = Number(messageId);
    const message = Number.isInteger(id) && context.chat?.[id];
    if (!message || message.is_user || message.is_system || type === 'first_message') return;
    const stream = context.streamingProcessor;
    if (stream && (!stream.isFinished || stream.isStopped)) return;
    const fingerprint = `${message.swipe_id ?? 0}\0${message.mes}`;
    if (seen.get(id) === fingerprint) return;
    seen.set(id, fingerprint);
    if (seen.size > 128) seen.delete(seen.keys().next().value);
    if (!['music', 'ambient', 'effects'].some(channelEnabled)) return;

    const prepared = prepareKeywordText(message.mes);
    const chatKey = currentChatKey(context);
    const now = Date.now();
    const winners = new Map();
    for (const entry of readyRules()) {
        const rule = entry.rule;
        if (winners.has(entry.channel) || rule.enabled === false || !channelEnabled(entry.channel) ||
            (rule.scope === 'chat' && (!chatKey || rule.chatKey !== chatKey)) || !validTarget(rule)) continue;
        if (lastFired.has(rule.id) && now - lastFired.get(rule.id) < (rule.cooldown ?? 10) * 1000) continue;
        if (matchesRule(entry, prepared)) winners.set(entry.channel, rule);
    }
    const generation = epoch;
    const results = await Promise.all([...winners].map(async ([channel, rule]) => {
        const token = ++channelRequests[channel];
        lastFired.set(rule.id, now);
        try {
            const success = await runRule(rule, channel);
            if (generation !== epoch || token !== channelRequests[channel]) return '';
            if (!success) return '';
            return rule.name || 'Untitled rule';
        } catch (error) {
            if (generation === epoch && token === channelRequests[channel]) keywordState.error = 'An audio rule could not play. Check its target and playback permissions.';
            return '';
        }
    }));
    if (generation !== epoch) return;
    const names = results.filter(Boolean);
    if (names.length) { keywordState.lastMatch = names.join(' · '); keywordState.error = ''; }
    notify();
}

export function resetKeywordChat() {
    epoch++;
    seen.clear();
    lastFired.clear();
    playbackState.ruleMusic = null;
    keywordState.lastMatch = '';
    keywordState.error = '';
    stopEffects();
    notify();
}

export function initKeywordRules() {
    const onMessage = (id, type) => { void processKeywordMessage(id, type); };
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, onMessage);
    eventSource.on(event_types.CHAT_CHANGED, resetKeywordChat);
    const changed = () => { invalidateKeywordRules(); notify(); };
    const events = ['keywordRulesChanged', 'tracksScanned', 'trackListChanged', 'playlistsChanged'];
    for (const name of events) audioEvents.addEventListener(name, changed);
    window.addEventListener('pagehide', () => {
        eventSource.removeListener(event_types.CHARACTER_MESSAGE_RENDERED, onMessage);
        eventSource.removeListener(event_types.CHAT_CHANGED, resetKeywordChat);
        for (const name of events) audioEvents.removeEventListener(name, changed);
        stopEffects();
    }, { once: true });
}
