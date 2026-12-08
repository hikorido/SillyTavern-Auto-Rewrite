import { getContext } from '../../../extensions.js';

const ANALYSIS_TAG_PATTERNS= [
    /<prex\b[^>]*>[\s\S]*?<\/prex>/gi,
    /<pre\b[^>]*>[\s\S]*?<\/pre>/gi,
    /<thinking\b[^>]*>[\s\S]*?<\/thinking>/gi,
    /<thought\b[^>]*>[\s\S]*?<\/thought>/gi,
    /<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi,
    /<JSONPatch\b[^>]*>[\s\S]*?<\/JSONPatch>/gi,
    /<status_block\b[^>]*>[\s\S]*?<\/status_block>/gi,
];

/**
 * Separates story prose from analysis/thinking/variable wrapper tags.
 * Also handles malformed <pre>...<pre> double opening tag pairs.
 */
function extractProse(rawText, { stripAnalysis = true } = {}) {
    const raw = String(rawText ?? '');
    if (!stripAnalysis) {
        return { prose: raw.trim(), extractedNotes: '', hadAnalysis: false };
    }

    let working = raw;
    const notes = [];

    const malformedPre = working.match(/<pre\b[^>]*>([\s\S]*?)<pre\b[^>]*>/i);
    if (malformedPre && !/<\/pre>/i.test(malformedPre[0])) {
        notes.push(malformedPre[1].trim());
        working = working.replace(malformedPre[0], '');
    }

    for (const pattern of ANALYSIS_TAG_PATTERNS) {
        working = working.replace(pattern, match => {
            const inner = match.replace(/^<[^>]+>|<\/[^>]+>$/g, '').trim();
            if (inner) notes.push(inner);
            return '';
        });
    }

    const contentMatch = working.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i);
    if (contentMatch && contentMatch[1].trim()) {
        working = contentMatch[1];
    } else {
        working = working.replace(/<\/?content\b[^>]*>/gi, '');
    }

    const prose = working.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return {
        prose: prose || raw.trim(),
        extractedNotes: notes.join('\n\n---\n\n'),
        hadAnalysis: notes.length > 0,
    };
}

const BAIBAI_KEYS = new Set([
    'baibai_book_memory',
    'baibai_book_vector_recall',
    'baibai_book_memory_history',
    'baibai_book_memory_state',
    'baibai_book_time_tag',
]);
const QQJ_KEYS = new Set(['qqj_v3_recalled_context', 'qqj_v3_prequel_context', 'myknots_story_clock']);
const SKIP_EXT_KEYS = new Set([
    '1_persona',
    '2_floating_prompt',
    '3_vectors',
    '4_vectors_data_bank',
    'QUIET_PROMPT',
    'STORY_STRING',
    '__STORY_STRING__',
    'PERSONA_DESCRIPTION',
    'TEMP_USER_MESSAGE',
    'baibai_book_time_tag',
    'baibai_book_memory',
    'myknots_story_clock',
]);
const SKIP_EXT_PREFIXES = [
    'auto_rewrite_',
    'DEPTH_PROMPT',
    'CUSTOM_WI_',
    'customDepthWI',
    'customWIOutlet',
    'xb_tavern_',
];

function clipText(text, maxChars) {
    const str = String(text ?? '').trim();
    if (!maxChars || str.length <= maxChars) return str;
    return `${str.slice(0, maxChars)}\n…（内容过长，已截断至 ${maxChars} 字）`;
}

function oneLine(str) {
    return String(str ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

export function stripFrontendNoise(text) {
    return String(text ?? '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '')
        .replace(/<!doctype\s+html[\s\S]*?<\/html>/gi, m => (m.length > 600 ? '' : m))
        .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{64,}/g, '[image-base64]')
        .replace(/<div\b[^>]*>[\s\S]*?<\/div>/gi, m => (m.length > 500 ? '' : m))
        .trim();
}

function cleanHistoryText(text) {
    return stripFrontendNoise(extractProse(text, { stripAnalysis: true }).prose);
}

/**
 * Finds the user input message that triggered the draft at `targetIndex`.
 */
export function findTurnUserInput(chat, targetIndex) {
    const list = Array.isArray(chat) ? chat : [];
    const end = Number.isInteger(targetIndex) ? Math.min(targetIndex, list.length) : list.length;
    for (let i = end - 1; i >= 0; i--) {
        const msg = list[i];
        if (!msg || msg.is_system) continue;
        if (msg.is_user) {
            return {
                index: i,
                name: msg.name || 'User',
                text: cleanHistoryText(msg.mes),
            };
        }
        break;
    }
    return { index: -1, name: 'User', text: '' };
}

export function detectEcosystemCompat() {
    const mvu = Boolean(globalThis.Mvu);
    const baibai = Boolean(globalThis.STBaiBaiBook && typeof globalThis.STBaiBaiBook.getSnapshot === 'function');
    let qqj = false;
    try {
        qqj = globalThis.qqj_v3_public_bridge_v1?.getStatus?.()?.status === 'ready';
    } catch {
        qqj = false;
    }
    const acu = Boolean(globalThis.AutoCardUpdaterAPI && typeof globalThis.AutoCardUpdaterAPI.exportTableAsJson === 'function');
    return { mvu, baibai, qqj, acu };
}

function collectMvuSummary(ctx, targetIndex, mvuBaseline = null, maxChars = 0) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    let statData = mvuBaseline?.stat_data;
    if (!statData) {
        for (let i = (Number.isInteger(targetIndex) ? targetIndex - 1 : chat.length - 1); i >= 0; i--) {
            const msg = chat[i];
            const d = msg?.variables?.[msg.swipe_id ?? 0]?.stat_data;
            if (d != null) { statData = d; break; }
        }
    }
    if (!statData && Number.isInteger(targetIndex) && chat[targetIndex]) {
        const msg = chat[targetIndex];
        statData = msg.variables?.[msg.swipe_id ?? 0]?.stat_data;
    }
    if (!statData) statData = ctx?.chatMetadata?.variables?.stat_data;
    if (!statData || typeof statData !== 'object') return '';

    try {
        const json = JSON.stringify(statData, null, 2);
        return maxChars > 0 ? clipText(json, maxChars) : json;
    } catch {
        return '';
    }
}

function formatBaiBaiSnapshotCompact(snapshot, userName = '主角') {
    if (!snapshot || typeof snapshot !== 'object') return '';
    const blocks = [];
    const st = snapshot.state || {};
    const meta = [];
    if (oneLine(st.time)) meta.push(`时间:${oneLine(st.time)}`);
    if (oneLine(st.location)) meta.push(`地点:${oneLine(st.location)}`);
    if (st.sceneFocus && typeof st.sceneFocus === 'object') {
        const sf = st.sceneFocus;
        if (oneLine(sf.situation)) meta.push(`局势:${oneLine(sf.situation)}`);
        if (Array.isArray(sf.participants) && sf.participants.length) meta.push(`在场:${sf.participants.join('、')}`);
        if (oneLine(sf.currentFocus)) meta.push(`焦点:${oneLine(sf.currentFocus)}`);
    }
    if (meta.length) blocks.push(`[柏宝书·时空与局势]\n${meta.join('；')}`);

    const p = snapshot.protagonist || {};
    const pFields = [['身份', p.identity], ['外貌', p.appearance], ['着装', p.outfit], ['状态', p.condition]]
        .filter(([, v]) => oneLine(v))
        .map(([k, v]) => `${k}:${oneLine(v)}`);
    if (pFields.length) blocks.push(`[柏宝书·主角(${userName})]\n${pFields.join('；')}`);

    if (Array.isArray(snapshot.npcs) && snapshot.npcs.length) {
        const npcs = snapshot.npcs.map(n => {
            const details = [];
            if (oneLine(n.relation)) details.push(`关系:${oneLine(n.relation)}`);
            if (n.affinityInner != null || n.affinityOuter != null) {
                details.push(`好感(内${n.affinityInner ?? '?'}/外${n.affinityOuter ?? '?'})`);
            }
            if (n.follow) details.push('随行');
            else if (oneLine(n.location)) details.push(`位置:${oneLine(n.location)}`);
            if (oneLine(n.condition)) details.push(`状态:${oneLine(n.condition)}`);
            return `- ${oneLine(n.name)}${details.length ? `：${details.join('，')}` : ''}`;
        });
        blocks.push(`[柏宝书·NPC 名册]\n${npcs.join('\n')}`);
    }

    if (Array.isArray(snapshot.plans) && snapshot.plans.length) {
        const open = snapshot.plans.filter(x => x?.status === 'open');
        if (open.length) {
            blocks.push(`[柏宝书·未了结伏笔与计划]\n${open.map(x => `- ${oneLine(x.content)}`).join('\n')}`);
        }
    }

    return blocks.join('\n\n');
}

function formatDatabaseTablesCompact(tableJson, maxChars = 0) {
    if (!tableJson || typeof tableJson !== 'object') return '';
    const blocks = [];
    for (const [key, sheet] of Object.entries(tableJson)) {
        if (!sheet || typeof sheet !== 'object' || key === 'mate') continue;
        const name = oneLine(sheet.name);
        const content = Array.isArray(sheet.content) ? sheet.content : [];
        if (!name || content.length <= 1) continue;
        const headers = Array.isArray(content[0]) ? content[0].slice(1) : [];
        const rows = content.slice(1).map((row, idx) => {
            const cells = [];
            const r = Array.isArray(row) ? row.slice(1) : [];
            for (let c = 0; c < Math.max(headers.length, r.length); c++) {
                const v = oneLine(r[c]);
                if (!v) continue;
                cells.push(`${oneLine(headers[c]) || `列${c + 1}`}:${v}`);
            }
            return cells.length ? `- [${idx + 1}] ${cells.join(' | ')}` : '';
        }).filter(Boolean);
        if (rows.length) blocks.push(`## ${name}\n${rows.join('\n')}`);
    }
    if (!blocks.length) return '';
    const full = `[数据库·结构化表格]\n${blocks.join('\n\n')}`;
    return maxChars > 0 ? clipText(full, maxChars) : full;
}

async function collectExternalMemorySummary(ctx, targetIndex, maxChars = 0, { worldInfo = '', charCard = '', mvuState = '' } = {}) {
    const sections = [];
    const breakdown = [];
    const skippedExtSlots = [];
    let excludeBaiBai = false;
    let excludeQqj = false;

    const pushSection = (label, rawText) => {
        const cleaned = stripFrontendNoise(rawText);
        if (!cleaned) return;
        sections.push(`[${label}]\n${cleaned}`);
        breakdown.push({ label, chars: cleaned.length });
    };

    const qqj = globalThis.qqj_v3_public_bridge_v1;
    try {
        if (qqj?.getStatus?.()?.status === 'ready') {
            excludeQqj = true;
            let recallText = '';
            let prequelText = '';
            if (typeof qqj.getPromptSnapshot === 'function') {
                const ps = qqj.getPromptSnapshot();
                if (ps?.status === 'ready') {
                    recallText = String(ps.recall?.text || '').trim();
                    prequelText = String(ps.prequel?.text || '').trim();
                }
            }
            if (!prequelText) prequelText = String(ctx?.extensionPrompts?.qqj_v3_prequel_context?.value || '').trim();
            if (!recallText) recallText = String(ctx?.extensionPrompts?.qqj_v3_recalled_context?.value || '').trim();
            if (prequelText) pushSection('千千结·前情材料', prequelText);
            if (recallText) pushSection('千千结·本轮召回与人物状态', recallText);
        }
    } catch { /* ignore qqj error */ }

    const bbs = globalThis.STBaiBaiBook;
    try {
        if (bbs && typeof bbs.getSnapshot === 'function') {
            excludeBaiBai = true;
            if (typeof bbs.getHistory === 'function') {
                const before = Number.isInteger(targetIndex) ? targetIndex : undefined;
                const hist = before !== undefined ? bbs.getHistory({ before }) : bbs.getHistory();
                const histText = String(hist?.relativeText || hist?.text || '').trim();
                if (histText) pushSection('柏宝书·历史事件概览', histText);
            }
            const snapText = formatBaiBaiSnapshotCompact(bbs.getSnapshot(), ctx?.name1 || '主角');
            if (snapText) {
                sections.push(snapText);
                breakdown.push({ label: '柏宝书·当前状态与人物快照', chars: snapText.length });
            }
            const recall = String(ctx?.extensionPrompts?.baibai_book_vector_recall?.value || '').trim();
            if (recall) pushSection('柏宝书·本轮向量召回', recall);
        }
    } catch { /* ignore baibai error */ }

    const acu = globalThis.AutoCardUpdaterAPI;
    try {
        const wiHasAcuTables = typeof worldInfo === 'string' && worldInfo.includes('st-memory-enhancement插件保存的全部表格数据');
        if (acu && typeof acu.exportTableAsJson === 'function' && !wiHasAcuTables) {
            const tbl = formatDatabaseTablesCompact(acu.exportTableAsJson(), 0);
            if (tbl) {
                sections.push(tbl);
                breakdown.push({ label: '数据库·结构化表格', chars: tbl.length });
            }
        }
    } catch { /* ignore database error */ }

    if (ctx?.extensionPrompts && typeof ctx.extensionPrompts === 'object') {
        for (const [key, entry] of Object.entries(ctx.extensionPrompts)) {
            if (!entry || typeof entry.value !== 'string' || !entry.value.trim()) continue;
            if (entry.position === -1) {
                skippedExtSlots.push({ key, chars: entry.value.length, reason: '未激活/出口槽' });
                continue;
            }
            if (SKIP_EXT_KEYS.has(key) || SKIP_EXT_PREFIXES.some(prefix => key.startsWith(prefix))) {
                skippedExtSlots.push({ key, chars: entry.value.length, reason: '系统/世界书内置槽' });
                continue;
            }
            if (excludeBaiBai && BAIBAI_KEYS.has(key)) continue;
            if (excludeQqj && QQJ_KEYS.has(key)) continue;

            const cleaned = stripFrontendNoise(entry.value);
            if (!cleaned) {
                skippedExtSlots.push({ key, chars: entry.value.length, reason: '纯前端样式/脚本噪声' });
                continue;
            }
            if ((worldInfo && worldInfo.includes(cleaned))
                || (charCard && charCard.includes(cleaned))
                || (mvuState && mvuState.includes(cleaned))
                || sections.some(s => s.includes(cleaned))) {
                skippedExtSlots.push({ key, chars: cleaned.length, reason: '与已有上下文重复' });
                continue;
            }
            sections.push(`[扩展槽:${key}]\n${cleaned}`);
            breakdown.push({ label: `扩展槽:${key}`, chars: cleaned.length });
        }
    }

    const joined = sections.join('\n\n');
    return {
        text: maxChars > 0 ? clipText(joined, maxChars) : joined,
        breakdown,
        skippedExtSlots,
    };
}

async function collectActiveWorldInfo(ctx, recentTexts = [], maxChars = 0) {
    if (!ctx || typeof ctx.getWorldInfoPrompt !== 'function') return '';
    try {
        const chatForWI = recentTexts.length ? [...recentTexts].reverse() : [''];
        const fields = typeof ctx.getCharacterCardFields === 'function' ? ctx.getCharacterCardFields() : {};
        const wiBudget = Math.max(16384, Number(ctx.maxContext) || 65536);
        const res = await ctx.getWorldInfoPrompt(chatForWI, wiBudget, true, {
            personaDescription: fields?.persona || '',
            characterDescription: fields?.description || '',
            characterPersonality: fields?.personality || '',
            characterDepthPrompt: fields?.charDepthPrompt || '',
            scenario: fields?.scenario || '',
            creatorNotes: fields?.creatorNotes || '',
            trigger: 'normal',
        });
        const chunks = [];
        const add = raw => {
            const c = stripFrontendNoise(raw);
            if (c && !chunks.includes(c)) chunks.push(c);
        };
        add(res?.worldInfoBefore);
        add(res?.worldInfoAfter);
        if (Array.isArray(res?.worldInfoDepth)) {
            for (const d of res.worldInfoDepth) {
                for (const t of d?.entries ?? []) add(t);
            }
        }
        const joined = chunks.join('\n\n');
        return maxChars > 0 ? clipText(joined, maxChars) : joined;
    } catch {
        return '';
    }
}

export async function gatherRewriteContextBundle(ctx, {
    targetIndex,
    contextTurns = 6,
    includeCharCard = true,
    includeWorldInfo = true,
    includeExternalMemory = true,
    includeMvuState = true,
    mvuBaseline = null,
    maxInputChars = 0,
} = {}) {
    if (!ctx) {
        return {
            charCard: '', worldInfo: '', externalMemory: '', memoryBreakdown: [],
            skippedExtSlots: [], mvuState: '', userInput: '', userInputName: 'User',
            historyText: '', truncated: false,
        };
    }

    const limit = Number.isFinite(Number(maxInputChars)) && Number(maxInputChars) > 0
        ? Math.floor(Number(maxInputChars))
        : 0;
    const capCard = limit > 0 ? Math.max(1200, Math.floor(limit * 0.12)) : 0;
    const capWorld = limit > 0 ? Math.max(1600, Math.floor(limit * 0.22)) : 0;
    const capMem = limit > 0 ? Math.max(2000, Math.floor(limit * 0.24)) : 0;
    const capMvu = limit > 0 ? Math.max(1000, Math.floor(limit * 0.08)) : 0;
    const capHist = limit > 0 ? Math.max(2000, Math.floor(limit * 0.34)) : 0;

    let charCard = '';
    if (includeCharCard && ctx.characterId != null && ctx.characters?.[ctx.characterId]) {
        const ch = ctx.characters[ctx.characterId];
        const parts = [];
        if (ch.name) parts.push(`角色名：${ch.name}`);
        if (ch.description) parts.push(`角色描述：\n${ch.description}`);
        if (ch.personality) parts.push(`性格摘要：${ch.personality}`);
        if (ch.scenario) parts.push(`场景背景：${ch.scenario}`);
        const persona = ctx.powerUserSettings?.persona_description || ctx.extensionPrompts?.['1_persona']?.value;
        if (persona) parts.push(`玩家({{user}})设定：${persona}`);
        const rawCard = parts.join('\n');
        charCard = capCard > 0 ? clipText(rawCard, capCard) : rawCard;
    }

    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const end = Number.isInteger(targetIndex) ? Math.min(targetIndex, chat.length) : chat.length;
    const turnInput = findTurnUserInput(chat, end);

    const historyEnd = turnInput.index >= 0 ? turnInput.index : end;
    const turns = Math.max(0, Math.min(30, Number(contextTurns) || 0));
    const historyLines = [];
    const scanTexts = [];
    if (turns > 0 && historyEnd > 0) {
        const slice = chat.slice(Math.max(0, historyEnd - turns * 2), historyEnd);
        for (const msg of slice) {
            if (!msg || msg.is_system || msg.extra?.bbs_omit === true) continue;
            const text = cleanHistoryText(msg.mes);
            if (!text) continue;
            scanTexts.push(text);
            const role = msg.is_user ? (msg.name || ctx.name1 || 'User') : (msg.name || ctx.name2 || 'Assistant');
            historyLines.push(`【${role}】\n${text}`);
        }
    }
    if (turnInput.text) scanTexts.push(turnInput.text);

    const rawHistory = historyLines.join('\n\n');
    const historyText = capHist > 0 && rawHistory.length > capHist
        ? `…（较早前文已按预算裁剪，保留最近 ${capHist} 字）…\n${rawHistory.slice(rawHistory.length - capHist)}`
        : rawHistory;
    const worldInfo = includeWorldInfo ? await collectActiveWorldInfo(ctx, scanTexts, capWorld) : '';
    const mvuState = includeMvuState ? collectMvuSummary(ctx, targetIndex, mvuBaseline, capMvu) : '';
    const extMemRes = includeExternalMemory
        ? await collectExternalMemorySummary(ctx, end, capMem, { worldInfo, charCard, mvuState })
        : { text: '', breakdown: [], skippedExtSlots: [] };
    const externalMemory = extMemRes.text;

    return {
        charCard,
        worldInfo,
        externalMemory,
        memoryBreakdown: extMemRes.breakdown,
        skippedExtSlots: extMemRes.skippedExtSlots,
        mvuState,
        userInput: turnInput.text,
        userInputName: turnInput.name || ctx.name1 || 'User',
        historyText,
        truncated: limit > 0 && (
            charCard.includes('已截断') || worldInfo.includes('已截断')
            || externalMemory.includes('已截断') || mvuState.includes('已截断')
            || historyText.includes('已按预算裁剪')
        ),
    };
}

export async function inspectPayloadBudget({
    draftText = '',
    targetIndex,
    baseFeedback = '',
    extraPromptText = '',
    contextTurns = 6,
    maxInputChars = 0,
} = {}) {
    const ctx = getContext?.();
    const bundle = await gatherRewriteContextBundle(ctx, {
        targetIndex,
        contextTurns,
        maxInputChars,
    });
    const cleanDraft = extractProse(draftText, { stripAnalysis: true }).prose;
    const slots = [
        { label: '角色卡与玩家人设', chars: bundle.charCard.length },
        { label: '当前激活世界书', chars: bundle.worldInfo.length },
        { label: '外部记忆（柏宝书/千千结/数据库）', chars: bundle.externalMemory.length },
        { label: 'MVU 变量状态', chars: bundle.mvuState.length },
        { label: '近期前文剧情', chars: bundle.historyText.length },
        { label: '本轮玩家原始输入', chars: bundle.userInput.length },
        { label: '生效修改意见', chars: String(baseFeedback || '').length + String(extraPromptText || '').length },
        { label: '待重写初稿正文', chars: cleanDraft.length },
    ];
    const totalChars = slots.reduce((sum, s) => sum + s.chars, 0);
    return {
        slots,
        memoryBreakdown: bundle.memoryBreakdown || [],
        skippedExtSlots: bundle.skippedExtSlots || [],
        totalChars,
        estTokens: Math.ceil(totalChars * 0.7),
        truncated: bundle.truncated,
        maxInputChars: Number(maxInputChars) || 0,
    };
}
