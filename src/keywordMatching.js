// Literal keyword groups: OR within each group, AND between groups, NOT for exclusions.
export function parseKeywords(value) {
    const words = Array.isArray(value) ? value : String(value || '').split(/[,\n]/);
    return [...new Set(words.filter(word => typeof word === 'string').map(word => word.trim()).filter(Boolean))];
}

export function ruleChannel(action) {
    if (['track', 'playlist', 'stopMusic'].includes(action)) return 'music';
    if (['ambient', 'stopAmbient'].includes(action)) return 'ambient';
    return action === 'effect' ? 'effects' : null;
}

function matcher(word, wholeWords) {
    const literal = word.normalize('NFKC').replace(/\s+/gu, ' ').toLowerCase();
    if (!wholeWords) return text => text.includes(literal);
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'u');
    return text => re.test(text);
}

export function compileRule(rule) {
    if (!rule || !ruleChannel(rule.action) || !Array.isArray(rule.groups)) return null;
    const groups = rule.groups.map(parseKeywords);
    // Empty positive conditions must never become a match-everything rule.
    if (!groups.length || groups.some(group => !group.length)) return null;
    const whole = rule.wholeWords !== false;
    return {
        rule, channel: ruleChannel(rule.action),
        groups: groups.map(group => group.map(word => matcher(word, whole))),
        exclude: parseKeywords(rule.exclude).map(word => matcher(word, whole)),
    };
}

export function prepareKeywordText(value) {
    const text = String(value || '').replace(/```[\s\S]*?```/g, ' ')
        .replace(/<(think|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]*>/g, ' ').normalize('NFKC').toLowerCase();
    const normalize = part => part.replace(/\s+/gu, ' ').trim();
    return {
        message: normalize(text),
        sentences: text.split(/(?<=[.!?。！？])["'”’]*\s+|\n+/u).map(normalize).filter(Boolean),
    };
}

export function matchesRule(compiled, prepared) {
    if (!compiled) return false;
    const parts = compiled.rule.matchScope === 'message' ? [prepared.message] : prepared.sentences;
    return parts.some(text => compiled.groups.every(group => group.some(test => test(text))) &&
        !compiled.exclude.some(test => test(text)));
}

export function summarizeRule(rule) {
    const groups = (rule.groups || []).map(group => `(${parseKeywords(group).join(' OR ')})`);
    const excludes = parseKeywords(rule.exclude);
    return groups.join(' AND ') + (excludes.length ? ` AND NOT (${excludes.join(' OR ')})` : '');
}
