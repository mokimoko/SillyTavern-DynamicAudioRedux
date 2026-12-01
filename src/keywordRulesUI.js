import { extension_settings } from '../../../../extensions.js';
import { audioEvents } from './state.js';
import { getStore, isStoreWritable, markDirty } from './dataStore.js';
import { keywordState, setKeywordChannel } from './keywordRules.js';
import { summarizeRule, ruleChannel } from './keywordMatching.js';
import { openKeywordRuleEditor } from './keywordRuleEditor.js';
import { ambientTitle } from './ambience.js';
import { escapeHtml as esc } from './text.js';
import { darToast, darConfirm } from './ui.js';

const channels = [
    { id: 'music', key: 'keyword_music_enabled', name: 'Music rules', hint: 'Matching rules take priority over emotion-based music.' },
    { id: 'ambient', key: 'keyword_ambient_enabled', name: 'Ambience rules', hint: 'Matching rules take priority over background-linked loops.' },
    { id: 'effects', key: 'effects_enabled', name: 'One-shot rules', hint: 'Play a matching effect once over the current music and ambience.' },
];

export const ruleAutomationSection = `
    <div class="dar-section">
        <div class="dar-section-title">Rule automation</div>
        ${channels.map(({ id, name, hint }) => `
            <div class="dar-field">
                <div class="dar-field-label"><div class="dar-field-name" id="dar-rule-${id}-label">${name}</div>
                    <div class="dar-field-hint">${hint}</div></div>
                <button type="button" class="dar-toggle dar-rule-toggle" role="switch" data-rule-channel="${id}"
                    aria-checked="false" aria-labelledby="dar-rule-${id}-label"></button>
            </div>`).join('')}
    </div>`;

export function wireRuleAutomation(settingsPanel, visible) {
    const switches = channels.map(channel => ({
        ...channel, button: settingsPanel.querySelector(`[data-rule-channel="${channel.id}"]`),
    }));
    function refresh() {
        if (!visible()) return;
        for (const { button, key } of switches) {
            const enabled = Boolean(extension_settings.audio[key]);
            button.classList.toggle('on', enabled);
            button.setAttribute('aria-checked', String(enabled));
        }
    }
    for (const { button, id, key } of switches) {
        button.addEventListener('click', () => setKeywordChannel(id, !extension_settings.audio[key]));
    }
    audioEvents.addEventListener('keywordChannelsChanged', refresh);
    audioEvents.addEventListener('effectsChanged', refresh);
    return refresh;
}

export const keywordRulesPanel = `
    <div data-rules="overview">
        <div class="dar-rule-list-head"><div class="dar-section-title">Keyword rules</div>
            <button type="button" class="dar-text-btn" data-rules="add"><i class="fa-solid fa-plus"></i> New rule</button></div>
        <div class="dar-field-hint" data-rules="priority">The first matching rule in each channel wins. Use the arrows to change priority.</div>
        <div class="dar-rule-list" data-rules="list"></div>
        <div class="dar-rule-status" data-rules="status" role="status"></div>
    </div>
    <form class="dar-rule-editor" data-rules="editor" hidden></form>`;

const actionLabel = rule => ({ track: 'Music track', playlist: 'Playlist', ambient: 'Ambience', effect: 'One-shot',
    stopMusic: 'Stop music', stopAmbient: 'Stop ambience' })[rule.action] || 'Unknown action';

export function wireKeywordRulesTab(panel, visible) {
    const q = name => panel.querySelector(`[data-rules="${name}"]`);
    let dirty = true;
    const usedChannels = new Set();
    function writable() {
        if (isStoreWritable()) return true;
        darToast.error('Restore the audio library before changing rules.');
        return false;
    }
    function changed(rules) {
        getStore().keywordRules = rules;
        markDirty();
        audioEvents.dispatchEvent(new CustomEvent('keywordRulesChanged'));
    }
    function refresh() {
        if (!visible()) return;
        const rules = getStore().keywordRules;
        if (dirty) {
            usedChannels.clear();
            for (const rule of rules) {
                if (rule.enabled !== false) usedChannels.add(ruleChannel(rule.action));
            }
        }
        const inactive = channels.filter(({ id, key }) => usedChannels.has(id) && !extension_settings.audio[key]);
        const disabledHint = inactive.length ? 'Off in Settings: ' + inactive.map(channel => channel.name).join(', ') + '.' : '';
        q('status').textContent = [keywordState.error || (keywordState.lastMatch ? `Last matched: ${keywordState.lastMatch}` : ''), disabledHint].filter(Boolean).join(' ');
        if (!dirty) return;
        q('priority').hidden = !rules.length;
        q('list').innerHTML = rules.length ? rules.map((rule, i) => {
            const name = esc(rule.name);
            const target = rule.target && (rule.action === 'playlist' ? rule.target : ambientTitle(rule.target));
            const destination = esc(target ? `${actionLabel(rule)} · ${target}` : actionLabel(rule));
            const conditions = esc(summarizeRule(rule));
            return `
            <article class="dar-field dar-rule-row" data-rule-id="${esc(rule.id)}">
                <span class="dar-rule-number">${i + 1}</span>
                <label class="dar-rule-check" title="${name}"><input type="checkbox" data-rule-enable${rule.enabled === false ? '' : ' checked'} aria-label="Enable ${name}"><strong>${name}</strong></label>
                <div class="dar-rule-detail" title="${destination}">${destination}</div>
                <div class="dar-field-hint dar-rule-conditions" title="${conditions}">${conditions}</div>
                <div class="dar-rule-actions">
                    <button type="button" class="dar-icon-btn" data-rule-up title="Higher priority" aria-label="Higher priority"${i === 0 ? ' disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                    <button type="button" class="dar-icon-btn" data-rule-down title="Lower priority" aria-label="Lower priority"${i === rules.length - 1 ? ' disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                    <button type="button" class="dar-text-btn" data-rule-edit>Edit</button>
                    <button type="button" class="dar-icon-btn" data-rule-delete title="Delete rule" aria-label="Delete rule"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </article>`;
        }).join('') : '<div class="dar-ambient-empty"><div>No rules yet</div><div class="dar-field-hint">Choose New rule to link words in a character reply to audio.</div></div>';
        dirty = false;
    }
    function closeEditor(focusId) {
        q('editor').hidden = true;
        q('editor').replaceChildren();
        q('overview').hidden = false;
        const row = focusId && q('list').querySelector(`[data-rule-id="${CSS.escape(focusId)}"]`);
        (row?.querySelector('[data-rule-edit]') || q('add')).focus();
    }
    function edit(rule) {
        if (!writable()) return;
        q('overview').hidden = true;
        openKeywordRuleEditor(q('editor'), rule, edited => {
            if (!writable()) return;
            const rules = [...getStore().keywordRules];
            const index = rules.findIndex(item => item.id === edited.id);
            if (index >= 0) rules[index] = { ...edited, enabled: rules[index].enabled }; else rules.push(edited);
            changed(rules);
            closeEditor(edited.id);
        }, () => closeEditor(rule?.id));
    }
    q('add').addEventListener('click', () => edit(null));
    q('list').addEventListener('change', e => {
        if (!e.target.matches('[data-rule-enable]')) return;
        if (!writable()) { dirty = true; refresh(); return; }
        const id = e.target.closest('[data-rule-id]').dataset.ruleId;
        changed(getStore().keywordRules.map(rule => rule.id === id ? { ...rule, enabled: e.target.checked } : rule));
        q('list').querySelector(`[data-rule-id="${CSS.escape(id)}"] [data-rule-enable]`)?.focus();
    });
    q('list').addEventListener('click', async e => {
        const row = e.target.closest('[data-rule-id]');
        if (!row) return;
        const rules = [...getStore().keywordRules];
        const index = rules.findIndex(rule => rule.id === row.dataset.ruleId);
        const rule = rules[index];
        if (e.target.closest('[data-rule-edit]')) { edit(rule); return; }
        if (e.target.closest('[data-rule-up], [data-rule-down]')) {
            if (!writable()) return;
            const next = index + (e.target.closest('[data-rule-up]') ? -1 : 1);
            if (next < 0 || next >= rules.length) return;
            [rules[index], rules[next]] = [rules[next], rules[index]];
            changed(rules);
            const moved = q('list').querySelector(`[data-rule-id="${CSS.escape(rule.id)}"]`);
            const direction = next < index ? '[data-rule-up]:enabled' : '[data-rule-down]:enabled';
            (moved?.querySelector(direction) || moved?.querySelector('[data-rule-edit]'))?.focus();
        }
        if (e.target.closest('[data-rule-delete]') && writable() && await darConfirm(`Delete “${rule.name}”?`, { title: 'Delete audio rule', danger: true })) {
            if (writable()) changed(getStore().keywordRules.filter(item => item.id !== rule.id));
            closeEditor();
        }
    });
    for (const name of ['keywordRulesChanged', 'tracksScanned', 'trackListChanged', 'playlistsChanged']) {
        audioEvents.addEventListener(name, () => { dirty = true; refresh(); });
    }
    for (const name of ['keywordChannelsChanged', 'keywordStatusChanged']) audioEvents.addEventListener(name, refresh);
    let effectsEnabled = extension_settings.audio.effects_enabled;
    audioEvents.addEventListener('effectsChanged', () => {
        if (effectsEnabled === extension_settings.audio.effects_enabled) return;
        effectsEnabled = extension_settings.audio.effects_enabled;
        refresh();
    });
    return { refresh };
}
