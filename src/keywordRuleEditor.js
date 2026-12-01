import { extension_settings, getContext } from '../../../../extensions.js';
import { getAllTrackPaths, getAmbientPaths, getSoundPaths, isEffectTrack } from './state.js';
import { ambientTitle } from './ambience.js';
import { currentChatKey } from './keywordRules.js';
import { compileRule, matchesRule, parseKeywords, prepareKeywordText, summarizeRule } from './keywordMatching.js';
import { escapeHtml as esc } from './text.js';

const options = (items, selected) => items.map(([value, label]) =>
    `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');

export function openKeywordRuleEditor(root, original, onSave, onCancel) {
    const rule = original || { id: globalThis.crypto.randomUUID(), name: '', groups: [[]], exclude: [], action: 'track', target: '',
        scope: 'all', cooldown: 10, wholeWords: true, matchScope: 'sentence', enabled: true };
    const foreignChat = rule.scope === 'chat' && rule.chatKey !== currentChatKey();
    root.hidden = false;
    root.innerHTML = `
        <div class="dar-section-title">${original ? 'Edit audio rule' : 'New audio rule'}</div>
        <label class="dar-rule-field">Rule name<input class="dar-upload-text" data-rule="name" required maxlength="120" value="${esc(rule.name)}" placeholder="Rain outside"></label>
        <div class="dar-field-hint">Separate words or phrases with commas or new lines. Each group matches any of its phrases (OR); all groups must match (AND).</div>
        <div data-rule="groups"></div>
        <button type="button" class="dar-text-btn" data-rule="add-group"><i class="fa-solid fa-plus"></i> Add AND condition</button>
        <label class="dar-rule-field">Unless it contains any (NOT)<textarea class="dar-upload-text" data-rule="exclude" rows="2" maxlength="10000" placeholder="remembered, imagined">${esc(parseKeywords(rule.exclude).join(', '))}</textarea></label>
        <div class="dar-rule-columns">
            <label class="dar-rule-field">Action<select class="dar-upload-select" data-rule="action">${options([
                ['track', 'Play music track'], ['playlist', 'Play playlist'], ['ambient', 'Play looping ambience'],
                ['effect', 'Play one-shot effect'], ['stopMusic', 'Stop music'], ['stopAmbient', 'Stop ambience'],
            ], rule.action)}</select></label>
            <label class="dar-rule-field" data-rule="target-field">Audio or playlist<select class="dar-upload-select" data-rule="target" aria-label="Audio or playlist"></select></label>
        </div>
        <div class="dar-rule-columns">
            <label class="dar-rule-field">Apply rule to<select class="dar-upload-select" data-rule="scope">${options([
                ['all', 'All chats'], ['chat', 'This chat'], ...(foreignChat ? [['saved', `Saved chat: ${rule.chatLabel || 'another chat'}`]] : []),
            ], foreignChat ? 'saved' : rule.scope)}</select></label>
            <label class="dar-rule-field">Cooldown (seconds)<input type="number" min="0" max="3600" class="dar-upload-text" data-rule="cooldown" value="${rule.cooldown ?? 10}"></label>
        </div>
        <details class="dar-rule-advanced"><summary>Matching options</summary>
            <label class="dar-rule-check"><input type="checkbox" data-rule="whole"${rule.wholeWords !== false ? ' checked' : ''}> Match whole words and phrases</label>
            <label class="dar-rule-field">Check conditions within<select class="dar-upload-select" data-rule="match-scope">${options([
                ['sentence', 'The same sentence or line'], ['message', 'The entire reply'],
            ], rule.matchScope || 'sentence')}</select></label>
        </details>
        <div class="dar-rule-summary" data-rule="summary"></div>
        <div class="dar-rule-test"><div class="dar-section-title">Match preview</div>
            <label class="dar-rule-field">Example reply<textarea class="dar-upload-text" rows="3" data-rule="test-text" placeholder="He threw a punch, but missed."></textarea></label>
            <span class="dar-field-hint" data-rule="test-result" role="status"></span>
        </div>
        <div class="dar-rule-error" data-rule="error" role="alert"></div>
        <div class="dar-rule-actions"><button type="submit" class="dar-text-btn dar-rule-save">Save rule</button><button type="button" class="dar-text-btn" data-rule="cancel">Cancel</button></div>`;
    const q = name => root.querySelector(`[data-rule="${name}"]`);
    function addGroup(words = []) {
        const group = document.createElement('div');
        group.className = 'dar-rule-group';
        group.innerHTML = `<label class="dar-rule-field"><span></span><textarea class="dar-upload-text" data-rule-group rows="2" maxlength="10000" placeholder="punch, kick, swung">${esc(parseKeywords(words).join(', '))}</textarea></label>
            <button type="button" class="dar-icon-btn" data-rule-remove title="Remove condition" aria-label="Remove condition"><i class="fa-solid fa-xmark"></i></button>`;
        q('groups').appendChild(group);
        relabelGroups();
    }
    function relabelGroups() {
        [...q('groups').children].forEach((group, i) => {
            group.querySelector('span').textContent = i ? 'AND also contains any' : 'Contains any (OR)';
            group.querySelector('button').disabled = q('groups').children.length === 1;
        });
    }
    function read() {
        const scope = q('scope').value;
        return {
            ...rule, name: q('name').value.trim(),
            groups: [...root.querySelectorAll('[data-rule-group]')].map(el => parseKeywords(el.value)),
            exclude: parseKeywords(q('exclude').value), action: q('action').value, target: q('target').value,
            cooldown: Number(q('cooldown').value), wholeWords: q('whole').checked,
            matchScope: q('match-scope').value, scope: scope === 'all' ? 'all' : 'chat',
            chatKey: scope === 'saved' ? rule.chatKey : scope === 'chat' ? currentChatKey() : '',
            chatLabel: scope === 'saved' ? rule.chatLabel : String(getContext().chatId || 'Current chat'),
        };
    }
    function updatePreview() {
        const rule = read();
        q('summary').textContent = summarizeRule(rule);
        const text = q('test-text').value.trim();
        let result = '';
        if (text) {
            const compiled = compileRule(rule);
            result = !compiled ? 'Add at least one phrase to each condition.'
                : matchesRule(compiled, prepareKeywordText(text)) ? 'Matches this rule.' : 'Does not match this rule.';
        }
        q('test-result').textContent = result;
    }
    function targets(selected) {
        const action = q('action').value;
        let entries = [];
        if (action === 'playlist') entries = Object.keys(extension_settings.audio.playlists || {}).map(name => [name, name]);
        else {
            const paths = action === 'track' ? getAllTrackPaths() : action === 'ambient' ? getAmbientPaths()
                : action === 'effect' ? getSoundPaths().filter(isEffectTrack) : [];
            entries = paths.map(path => [path, ambientTitle(path)]);
        }
        entries.sort((a, b) => a[1].localeCompare(b[1]));
        q('target-field').hidden = action.startsWith('stop');
        if (selected && !entries.some(([value]) => value === selected)) entries.unshift([selected, `Unavailable: ${ambientTitle(selected)}`]);
        q('target').innerHTML = '<option value="">Choose…</option>' + options(entries, selected);
        q('target').dataset.unavailable = selected && entries[0]?.[1].startsWith('Unavailable:') ? selected : '';
    }
    for (const group of rule.groups) addGroup(group);
    targets(rule.target);
    updatePreview();
    root.oninput = () => { q('error').textContent = ''; updatePreview(); };
    root.onchange = e => { if (e.target === q('action')) targets(''); };
    root.onclick = e => {
        if (e.target.closest('[data-rule="add-group"]')) { addGroup(); updatePreview(); }
        if (e.target.closest('[data-rule-remove]') && q('groups').children.length > 1) {
            e.target.closest('.dar-rule-group').remove(); relabelGroups(); updatePreview();
        }
        if (e.target.closest('[data-rule="cancel"]')) onCancel();
    };
    root.onsubmit = e => {
        e.preventDefault();
        const edited = read();
        let error = '';
        if (!edited.name) error = 'Give the rule a name.';
        else if (!compileRule(edited)) error = 'Add at least one word or phrase to each condition.';
        else if (!edited.action.startsWith('stop') && (!edited.target || edited.target === q('target').dataset.unavailable)) error = 'Choose an available track, playlist or sound.';
        else if (edited.scope === 'chat' && !edited.chatKey) error = 'Open a chat first, or choose All chats.';
        else if (!Number.isFinite(edited.cooldown) || edited.cooldown < 0 || edited.cooldown > 3600) error = 'Cooldown must be between 0 and 3600 seconds.';
        q('error').textContent = error;
        if (!error) onSave(edited);
    };
    q('name').focus();
}
