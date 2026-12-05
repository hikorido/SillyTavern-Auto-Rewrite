export const REWRITER_PROMPT_POSITIONS = ['after_all', 'in_chat', 'after_main', 'before_main'];
export const REWRITER_PROMPT_ROLES = ['system', 'user', 'assistant'];

const DEFAULT_PROMPT_TYPES = {
    NONE: -1,
    IN_PROMPT: 0,
    IN_CHAT: 1,
    BEFORE_PROMPT: 2,
};

const DEFAULT_PROMPT_ROLES = {
    SYSTEM: 0,
    USER: 1,
    ASSISTANT: 2,
};

export const REWRITER_PROMPT_TEMPLATES = [
    {
        key: 'skip_cot',
        name: '跳过原预设思维链 / 草稿本',
        position: 'after_all',
        role: 'system',
        depth: 0,
        content: `[重写阶段最高优先级覆盖指令]
当前为「正文重写」任务，而非首轮起稿。请直接忽略原预设中要求输出的思维链、思考过程、草稿本、剧情规划或自检标签（例如 <thinking>、<thought>、草稿本等过程块）。
请严格依据前文的修改意见，直接输出重写后的完整正文内容，不要重复原预设的思考模板或额外说明。`,
    },
    {
        key: 'skip_cot_keep_mvu',
        name: '跳过思维链（保留 MVU 变量块）',
        position: 'after_all',
        role: 'system',
        depth: 0,
        content: `[重写阶段最高优先级覆盖指令]
当前为「正文重写」任务：
1. 直接跳过原预设要求输出的思维链、<thinking>、草稿本或前置分析模板，无需再输出原思维链。
2. 严格落实修改意见重写正文后，必须照常保留并输出本轮所需的 <UpdateVariable> / MVU 状态变量更新块（不可遗漏或删减变量标签）。`,
    },
];

export function newRewriterPromptId() {
    return `rw-inj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createEntryFromTemplate(templateKey = '') {
    const tpl = REWRITER_PROMPT_TEMPLATES.find(item => item.key === templateKey);
    if (!tpl) {
        return {
            id: newRewriterPromptId(),
            name: '自定义重写注入提示词',
            enabled: true,
            position: 'after_all',
            role: 'system',
            depth: 0,
            content: '',
        };
    }
    return {
        id: newRewriterPromptId(),
        name: tpl.name,
        enabled: true,
        position: tpl.position,
        role: tpl.role,
        depth: tpl.depth,
        content: tpl.content,
    };
}

export function normalizeRewriterPromptEntry(raw, fallbackIndex = 0) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const id = typeof src.id === 'string' && src.id.trim()
        ? src.id.trim()
        : `rw-inj-legacy-${fallbackIndex}`;
    const name = typeof src.name === 'string' ? src.name : `注入提示词 #${fallbackIndex + 1}`;
    const enabled = src.enabled !== false;
    const position = REWRITER_PROMPT_POSITIONS.includes(src.position) ? src.position : 'after_all';
    const role = REWRITER_PROMPT_ROLES.includes(src.role) ? src.role : 'system';
    const depthNum = Math.floor(Number(src.depth));
    const depth = Number.isFinite(depthNum) ? Math.max(0, Math.min(20, depthNum)) : 0;
    const content = typeof src.content === 'string' ? src.content : '';
    return { id, name, enabled, position, role, depth, content };
}

export function normalizeRewriterPromptSettings(target) {
    let changed = false;
    if (!target.rewriterPrompt || typeof target.rewriterPrompt !== 'object') {
        target.rewriterPrompt = {};
        changed = true;
    }
    const rp = target.rewriterPrompt;
    if (typeof rp.enabled !== 'boolean') {
        rp.enabled = false;
        changed = true;
    }
    if (!Array.isArray(rp.entries)) {
        const seeded = createEntryFromTemplate('skip_cot');
        seeded.id = 'rw-inj-default-skip-cot';
        rp.entries = [seeded];
        changed = true;
    } else {
        const normalized = rp.entries.map((entry, idx) => normalizeRewriterPromptEntry(entry, idx));
        if (JSON.stringify(normalized) !== JSON.stringify(rp.entries)) {
            rp.entries = normalized;
            changed = true;
        }
    }
    return changed;
}

export function resolveActiveRewriterPrompts(settings) {
    const rp = settings?.rewriterPrompt;
    if (!rp || !rp.enabled) {
        return { enabled: false, entries: [] };
    }
    const entries = (Array.isArray(rp.entries) ? rp.entries : [])
        .map((e, i) => normalizeRewriterPromptEntry(e, i))
        .filter(e => e.enabled && Boolean(String(e.content || '').trim()));
    return { enabled: true, entries };
}

export function summarizeRewriterPromptStatus(settings) {
    const rp = settings?.rewriterPrompt;
    if (!rp?.enabled) {
        return {
            active: false,
            count: 0,
            summaryText: '已关闭',
        };
    }
    const plan = resolveActiveRewriterPrompts(settings);
    if (!plan.entries.length) {
        return {
            active: false,
            count: 0,
            summaryText: '已开启（无启用条目）',
        };
    }
    return {
        active: true,
        count: plan.entries.length,
        summaryText: `已启用 ${plan.entries.length} 条`,
    };
}

export function buildRewriterPromptPlan(settings) {
    const resolved = resolveActiveRewriterPrompts(settings);
    return {
        enabled: resolved.enabled && resolved.entries.length > 0,
        entries: resolved.entries.map(e => ({ ...e })),
    };
}

function mapRoleEnum(role, promptRoles = DEFAULT_PROMPT_ROLES) {
    if (role === 'user') return promptRoles.USER ?? 1;
    if (role === 'assistant') return promptRoles.ASSISTANT ?? 2;
    return promptRoles.SYSTEM ?? 0;
}

function mapPositionEnum(position, promptTypes = DEFAULT_PROMPT_TYPES) {
    if (position === 'before_main') return promptTypes.BEFORE_PROMPT ?? 2;
    if (position === 'after_main') return promptTypes.IN_PROMPT ?? 0;
    return promptTypes.IN_CHAT ?? 1;
}

export function clearRewriterExtraPrompts(ctx, job) {
    if (!job) return;
    const keys = Array.isArray(job.extraInjectionKeys) ? job.extraInjectionKeys : [];
    const extPrompts = ctx?.extensionPrompts;
    if (extPrompts && typeof extPrompts === 'object') {
        for (const key of keys) {
            delete extPrompts[key];
        }
    }
    job.extraInjectionKeys = [];
}

export function applyRewriterExtensionPrompts(ctx, job, type = 'swipe', {
    promptTypes = DEFAULT_PROMPT_TYPES,
    promptRoles = DEFAULT_PROMPT_ROLES,
} = {}) {
    if (!job) return { applied: 0, keys: [] };
    clearRewriterExtraPrompts(ctx, job);

    const plan = job.extraPromptPlan;
    if (!plan?.enabled || typeof ctx?.setExtensionPrompt !== 'function') {
        return { applied: 0, keys: [] };
    }

    const items = plan.entries || [];
    if (!items.length) return { applied: 0, keys: [] };

    let baseDepth = 0;
    if (job.inplace && type !== 'swipe' && Array.isArray(ctx.chat) && Number.isInteger(job.index)) {
        const tail = ctx.chat.slice(job.index);
        baseDepth = tail.filter(m => !m.is_system || Array.isArray(m.extra?.tool_invocations)).length;
    }

    const substitute = typeof ctx.substituteParams === 'function'
        ? text => ctx.substituteParams(text)
        : text => text;

    const keys = [];
    for (let i = 0; i < items.length; i++) {
        const entry = items[i];
        const text = String(substitute(entry.content) ?? '').trim();
        if (!text) continue;
        const key = `auto_rewrite_${job.id}_extra_${i}`;
        const posEnum = mapPositionEnum(entry.position, promptTypes);
        const roleEnum = mapRoleEnum(entry.role, promptRoles);
        // Native swipe pipeline has no post-assembly tail hook, so 'after_all' maps to IN_CHAT at depth 0
        const depth = (entry.position === 'in_chat' || entry.position === 'after_all')
            ? (baseDepth + (entry.position === 'in_chat' ? (entry.depth || 0) : 0))
            : 0;
        ctx.setExtensionPrompt(key, text, posEnum, depth, false, roleEnum);
        keys.push(key);
    }

    job.extraInjectionKeys = keys;
    return { applied: keys.length, keys };
}
