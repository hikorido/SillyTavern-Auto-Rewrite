import { createFeedbackLibraryUI } from './feedback-library-ui.js';
import { REWRITER_PROMPT_TEMPLATES, createEntryFromTemplate, summarizeRewriterPromptStatus } from './rewriter-prompt.js';

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function duration(ms) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${seconds}秒`;
}

function createFloatingMenu() {
    const menu = document.createElement('div');
    menu.className = 'auto-rewrite-menu';
    menu.setAttribute('popover', 'manual');
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    menu.innerHTML = `<div class="auto-rewrite-menu-search" hidden><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" placeholder="输入关键字筛选…" autocomplete="off" spellcheck="false" aria-label="筛选列表"></div><div class="auto-rewrite-menu-list"></div><p class="auto-rewrite-menu-empty" hidden>没有匹配项</p>`;
    const searchWrap = menu.querySelector('.auto-rewrite-menu-search');
    const searchInput = menu.querySelector('.auto-rewrite-menu-search input');
    const list = menu.querySelector('.auto-rewrite-menu-list');
    const empty = menu.querySelector('.auto-rewrite-menu-empty');

    let state = null;
    let closeTimer = null;

    const finishClose = () => {
        if ('hidePopover' in menu && menu.matches(':popover-open')) {
            try { menu.hidePopover(); } catch {}
        }
        menu.hidden = true;
        menu.classList.remove('is-closing');
        menu.remove();
    };

    const close = immediate => {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (!state) { finishClose(); return; }
        const prevAnchor = state.anchor;
        state = null;
        prevAnchor.setAttribute('aria-expanded', 'false');
        if (immediate) { finishClose(); return; }
        menu.classList.add('is-closing');
        closeTimer = setTimeout(() => { closeTimer = null; if (!state) finishClose(); }, 130);
    };

    const position = box => {
        const rect = box.getBoundingClientRect();
        const pad = 12;
        const width = Math.min(Math.max(rect.width, 280), window.innerWidth - pad * 2);
        const left = Math.max(pad, Math.min(rect.left, window.innerWidth - width - pad));
        const below = window.innerHeight - rect.bottom - pad - 6;
        const above = rect.top - pad - 6;
        const placeAbove = below < 72 && above > below;
        const avail = Math.max(0, placeAbove ? above : below);
        const maxHeight = Math.min(340, Math.max(88, avail));
        menu.style.width = `${Math.round(width)}px`;
        menu.style.left = `${Math.round(left)}px`;
        list.style.maxHeight = `${Math.round(maxHeight - (searchWrap.hidden ? 10 : 48))}px`;
        if (placeAbove) {
            menu.style.top = 'auto';
            menu.style.bottom = `${Math.round(window.innerHeight - rect.top + 6)}px`;
            menu.dataset.side = 'top';
        } else {
            menu.style.bottom = 'auto';
            menu.style.top = `${Math.round(rect.bottom + 6)}px`;
            menu.dataset.side = 'bottom';
        }
    };

    const setHighlight = (btn, ensureVisible = false) => {
        for (const el of list.querySelectorAll('.auto-rewrite-menu-item.is-active')) el.classList.remove('is-active');
        if (!btn) return;
        btn.classList.add('is-active');
        if (!ensureVisible) return;
        const top = btn.offsetTop - list.offsetTop;
        const bottom = top + btn.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top - 4;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 4;
    };

    const pickItem = value => {
        const pick = state?.onPick;
        close();
        pick?.(value);
    };

    const renderItems = (query = '') => {
        if (!state) return;
        const q = query.trim().toLowerCase();
        const filtered = q
            ? state.items.filter(item => `${item.label} ${item.tag || ''} ${item.sub || ''}`.toLowerCase().includes(q))
            : state.items;
        list.replaceChildren(...filtered.map(item => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'auto-rewrite-menu-item';
            btn.setAttribute('role', 'option');
            btn.dataset.value = item.value;
            const active = item.value === state.value;
            btn.setAttribute('aria-selected', String(active));
            if (item.disabled) btn.disabled = true;

            const main = document.createElement('span');
            main.className = 'auto-rewrite-menu-text';
            const title = document.createElement('span');
            title.className = 'auto-rewrite-menu-label';
            title.textContent = item.label;
            title.title = item.label;
            main.append(title);
            if (item.sub && item.sub !== item.label) {
                const sub = document.createElement('small');
                sub.className = 'auto-rewrite-menu-sub';
                sub.textContent = item.sub;
                main.append(sub);
            }
            btn.append(main);
            if (item.tag) {
                const tag = document.createElement('span');
                tag.className = 'auto-rewrite-menu-tag';
                tag.textContent = item.tag;
                btn.append(tag);
            }
            const check = document.createElement('i');
            check.className = 'fa-solid fa-check auto-rewrite-menu-check';
            check.setAttribute('aria-hidden', 'true');
            btn.append(check);
            btn.addEventListener('pointerenter', () => { if (!btn.disabled) setHighlight(btn, false); });
            btn.addEventListener('click', () => pickItem(item.value));
            return btn;
        }));
        empty.hidden = filtered.length > 0;
        const initial = list.querySelector('[aria-selected="true"]') ?? list.querySelector('.auto-rewrite-menu-item:not(:disabled)');
        setHighlight(initial);
    };

    searchInput.addEventListener('input', () => renderItems(searchInput.value));

    const open = ({ anchor, box = anchor, items, value, onPick, focusSearch = true, keepOpen = false }) => {
        if (state?.anchor === anchor) { if (!keepOpen) close(); return; }
        close(true);
        if (!items.length) return;
        state = { anchor, box, items, value, onPick };
        anchor.setAttribute('aria-expanded', 'true');
        const host = anchor.closest('dialog') ?? document.body;
        host.append(menu);
        menu.classList.remove('is-closing');
        searchWrap.hidden = items.length < 7;
        searchInput.placeholder = `搜索 ${items.filter(i => !i.disabled).length} 个选项…`;
        searchInput.value = '';
        renderItems('');
        menu.hidden = false;
        if ('showPopover' in menu) {
            try { menu.showPopover(); } catch {}
        }
        position(box);
        const selected = list.querySelector('[aria-selected="true"]');
        if (selected) list.scrollTop = Math.max(0, selected.offsetTop - list.offsetTop - list.clientHeight / 2 + selected.offsetHeight / 2);
        if (focusSearch && !searchWrap.hidden && window.innerWidth > 640) searchInput.focus({ preventScroll: true });
    };

    const update = ({ anchor, items, value }) => {
        if (state?.anchor !== anchor || JSON.stringify([state.items, state.value]) === JSON.stringify([items, value])) return;
        const highlighted = list.querySelector('.is-active')?.dataset.value;
        const scroll = list.scrollTop;
        state.items = items; state.value = value;
        searchWrap.hidden = items.length < 7;
        searchInput.placeholder = `搜索 ${items.filter(i => !i.disabled).length} 个选项…`;
        renderItems(searchInput.value);
        const previous = [...list.querySelectorAll('.auto-rewrite-menu-item:not(:disabled)')]
            .find(item => item.dataset.value === highlighted);
        if (previous) setHighlight(previous);
        list.scrollTop = scroll;
        position(state.box);
    };

    const handlePointerDown = event => {
        if (!state) return;
        const target = event.target;
        if (target instanceof Node && (menu.contains(target) || state.anchor.contains(target) || state.box.contains(target))) return;
        close();
    };
    const handleKeyDown = event => {
        if (!state) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            const anchor = state.anchor;
            close();
            anchor.focus({ preventScroll: true });
            return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const opts = [...list.querySelectorAll('.auto-rewrite-menu-item:not(:disabled)')];
            if (!opts.length) return;
            const idx = opts.findIndex(el => el.classList.contains('is-active'));
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const next = idx === -1 ? (step > 0 ? 0 : opts.length - 1) : (idx + step + opts.length) % opts.length;
            setHighlight(opts[next], true);
            return;
        }
        if (event.key === 'Enter' && (event.target === searchInput || menu.contains(event.target))) {
            const active = list.querySelector('.auto-rewrite-menu-item.is-active:not(:disabled)');
            if (!active) return;
            event.preventDefault();
            event.stopPropagation();
            pickItem(active.dataset.value ?? '');
        }
    };
    const handleViewportChange = event => {
        if (!state) return;
        if (event?.type === 'scroll' && event.target instanceof Node && menu.contains(event.target)) return;
        close(true);
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    document.addEventListener('scroll', handleViewportChange, true);

    return {
        open,
        update,
        close: () => close(false),
        isOpen: () => Boolean(state),
        isOpenFor: anchor => state?.anchor === anchor,
        destroy() {
            close(true);
            document.removeEventListener('pointerdown', handlePointerDown, true);
            document.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('resize', handleViewportChange);
            document.removeEventListener('scroll', handleViewportChange, true);
        },
    };
}

function setDropdownButton(btn, items, value) {
    const matched = items.find(i => i.value === value) ?? items[0];
    btn.querySelector('[data-btn-label]').textContent = matched?.label || '';
    const tagEl = btn.querySelector('[data-btn-tag]');
    const tag = matched?.tag || '';
    tagEl.hidden = !tag;
    tagEl.textContent = tag;
    btn.dataset.items = JSON.stringify(items);
    btn.dataset.value = value;
}

export function createRewriteUI({ getSettings, getView, onVersions, getRouting, onRoute, onRefreshModels, onMainProfile, onMainModel, onRefreshMainModels, onAuto, onMagicWandToggle, onQuickChange, onQuickHistorySettings, onLibraryChange, onRewrite, onJump, onMutation, getEcosystemCompat, getMvuDeferStatus, getPresetRouting, inspectPayloadBudget, computeTextDiff, getDiffFloors }) {
    let settingsLauncher, settingsEntry, bar, quickBox, dialog, budgetDialog, diffDialog, quickHistoryDialog, observer, chatResizeObserver, frame, poll, clock, shown, wasBusy = false;
    const ensureBarVisible = (forceBottom = false) => {
        if (!bar?.isConnected || bar.hidden) return;
        const chat = document.getElementById('chat');
        if (!chat) return;
        const chatRect = chat.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        if (barRect.height <= 0) return;
        const clippedBottom = barRect.bottom - (chatRect.bottom - 10);
        const partiallyVisible = barRect.top < chatRect.bottom && clippedBottom > 1;
        const nearBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight <= 180;
        if (partiallyVisible || (forceBottom && nearBottom && clippedBottom > 1)) {
            chat.scrollTop += Math.ceil(clippedBottom);
        }
    };
    const toolbarObserver = new ResizeObserver(() => {
        if (!bar?.parentElement) return;
        const row = bar.querySelector('.auto-rewrite-row');
        if (!row) return;
        const style = getComputedStyle(bar);
        const available = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (available > 0 && row.offsetWidth > 0) {
            row.style.setProperty('--rewrite-row-scale', Math.min(1, available / row.offsetWidth));
        }
        requestAnimationFrame(() => ensureBarVisible(Boolean(shown?.busy)));
    });
    let inlineNetworkLabel;
    let disposed = false;
    const forms = new Set();
    const requests = new Map();
    let formSequence = 0;
    const menu = createFloatingMenu();
    const refresh = () => {
        if (disposed || frame || document.hidden) return;
        frame = requestAnimationFrame(() => { frame = null; render(); });
    };
    const onVisibility = () => {
        if (frame) { cancelAnimationFrame(frame); frame = null; }
        if (!document.hidden) refresh();
    };
    const library = createFeedbackLibraryUI({ getSettings, createMenu: createFloatingMenu,
        onChange: () => { onLibraryChange(); refresh(); }, onOpen: () => menu.close() });
    document.addEventListener('visibilitychange', onVisibility);
    const abortForm = (root, role) => {
        const prefix = `${root.dataset.formId}:${role ? `${role}` : ''}`;
        for (const [key, req] of requests) {
            if (key.startsWith(prefix)) { req.abort(); requests.delete(key); }
        }
    };
    const triggerRefresh = async (root, role, msgKey, fetcher) => {
        const key = `${root.dataset.formId}:${role}`;
        requests.get(key)?.abort();
        const request = new AbortController();
        const timeout = setTimeout(() => request.abort(), 20000);
        requests.set(key, request);
        root.dataset[msgKey] = '正在读取模型列表…'; sync();
        try {
            await fetcher(request.signal);
            if (requests.get(key) === request) delete root.dataset[msgKey];
        } catch (error) {
            if (requests.get(key) === request) root.dataset[msgKey] = request.signal.aborted
                ? '读取已取消或超时，可以手动填写型号' : error.message;
        } finally {
            clearTimeout(timeout);
            if (requests.get(key) === request) requests.delete(key);
            sync();
        }
    };
    const controls = () => {
        const root = document.createElement('div');
        root.className = 'auto-rewrite-controls';
        const seq = ++formSequence;
        root.dataset.formId = String(seq);
        root.innerHTML = `<label class="auto-rewrite-setting-toggle"><span><b>首轮完成后自动重写</b></span><input type="checkbox" data-auto></label>
            <section class="auto-rewrite-preset-card" aria-label="写作预设">
                <h4>写作预设</h4>
                <div class="auto-rewrite-preset-grid">
                    ${[['firstRoundPreset', '首轮预设', 'fa-feather-pointed'], ['rewritePreset', '重写预设', 'fa-pen-to-square']].map(([key, label, icon]) => `
                        <div class="auto-rewrite-preset-field">
                            <span><i class="fa-solid ${icon}" aria-hidden="true"></i>${label}</span>
                            <button type="button" data-round-preset="${key}" class="auto-rewrite-select-btn" aria-label="${label}" aria-haspopup="listbox" aria-expanded="false">
                                <span class="auto-rewrite-select-text" data-btn-label></span><span data-btn-tag hidden></span><i class="fa-solid fa-chevron-down auto-rewrite-caret" aria-hidden="true"></i>
                            </button>
                        </div>`).join('')}
                </div>
            </section>
            <div data-feedback-library-placeholder></div>
            <details class="auto-rewrite-model-card auto-rewrite-extra-card" data-inj-card aria-label="重写阶段提示词注入">
                <summary class="auto-rewrite-disclosure"><b>重写阶段提示词注入</b><span data-inj-summary>已关闭</span></summary>
                <div class="auto-rewrite-extra-body">
                    <div class="auto-rewrite-inj-toolbar">
                        <label class="auto-rewrite-quick-toggle"><input type="checkbox" role="switch" data-inj-enabled><span>启用重写阶段附加提示词</span></label>
                        <div class="auto-rewrite-inj-tpl-btns">
                            ${REWRITER_PROMPT_TEMPLATES.map(t => `<button type="button" class="auto-rewrite-mini-btn" data-inj-add="${t.key}">+ ${escapeHtml(t.name.replace(/（.*）/, ''))}</button>`).join('')}
                            <button type="button" class="auto-rewrite-mini-btn" data-inj-add="">+ 空白</button>
                        </div>
                    </div>
                    <div class="auto-rewrite-inj-list" data-inj-list></div>
                </div>
            </details>
            <details open class="auto-rewrite-model-card" aria-label="模型与 API 设置">
                <summary class="auto-rewrite-disclosure"><b>模型设置</b><span data-route-summary></span></summary>
                <div class="auto-rewrite-route-group" data-group="main">
                    <div class="auto-rewrite-route-title"><span class="auto-rewrite-role-tag">聊天模型（全局）</span></div>
                    <div class="auto-rewrite-route-fields">
                        <div class="auto-rewrite-label"><span>API 配置</span><button type="button" class="auto-rewrite-select-btn" data-main-profile aria-haspopup="listbox" aria-expanded="false" aria-label="主 API 连接配置"><span class="auto-rewrite-select-text" data-btn-label></span><span class="auto-rewrite-select-tag" data-btn-tag hidden></span><i class="fa-solid fa-chevron-down auto-rewrite-caret" aria-hidden="true"></i></button></div>
                        <div class="auto-rewrite-label"><span>模型</span><div class="auto-rewrite-combo"><input type="text" autocomplete="off" spellcheck="false" data-main-model aria-label="主 API 模型"><button type="button" class="auto-rewrite-combo-btn auto-rewrite-picker-btn" data-main-picker aria-haspopup="listbox" aria-expanded="false" title="从列表选择主模型" aria-label="展开主模型列表"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button><button type="button" class="auto-rewrite-combo-btn" data-refresh-main title="读取主 API 的模型列表" aria-label="刷新主 API 模型列表"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button></div></div>
                    </div>
                    <p class="auto-rewrite-model-hint" data-main-hint hidden></p>
                </div>
                <div class="auto-rewrite-route-group" data-group="rewrite">
                    <div class="auto-rewrite-route-title"><span class="auto-rewrite-role-tag is-accent">重写专用</span></div>
                    <div class="auto-rewrite-route-fields">
                        <div class="auto-rewrite-label"><span>API 配置</span><button type="button" class="auto-rewrite-select-btn" data-profile aria-haspopup="listbox" aria-expanded="false" aria-label="重写使用的 API 配置"><span class="auto-rewrite-select-text" data-btn-label></span><span class="auto-rewrite-select-tag" data-btn-tag hidden></span><i class="fa-solid fa-chevron-down auto-rewrite-caret" aria-hidden="true"></i></button></div>
                        <div class="auto-rewrite-label"><span>模型</span><div class="auto-rewrite-combo"><input type="text" autocomplete="off" spellcheck="false" data-model aria-label="重写模型"><button type="button" class="auto-rewrite-combo-btn auto-rewrite-picker-btn" data-model-picker aria-haspopup="listbox" aria-expanded="false" title="从列表选择重写模型" aria-label="展开重写模型列表"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button><button type="button" class="auto-rewrite-combo-btn" data-refresh-models title="读取重写 API 的模型列表" aria-label="刷新重写模型列表"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button></div></div>
                    </div>
                    <p class="auto-rewrite-model-hint" data-model-hint></p>
                </div>
                </details>
            <details class="auto-rewrite-model-card auto-rewrite-extra-card" data-eco-card aria-label="生态兼容与体量体检">
                <summary class="auto-rewrite-disclosure"><b>生态兼容与体量体检</b><span data-eco-summary></span></summary>
                <div class="auto-rewrite-extra-body">
                    <ul class="auto-rewrite-eco-connections" data-eco-connections aria-label="连接状态"></ul>
                    <div class="auto-rewrite-eco-actions">
                        <button type="button" class="auto-rewrite-mini-btn" data-open-budget aria-label="体量预览，零消耗" title="预览输入体量（零消耗）">体量预览</button>
                        <button type="button" class="auto-rewrite-mini-btn" data-open-diff>版本对比</button>
                    </div>
                    <div class="auto-rewrite-eco-mvu">
                        <label class="auto-rewrite-setting-toggle"><span><b>MVU 额外模型解析延迟联动</b></span><input type="checkbox" role="switch" data-mvu-defer aria-describedby="auto-rewrite-mvu-hint"></label>
                        <p id="auto-rewrite-mvu-hint" class="auto-rewrite-model-hint" data-mvu-defer-hint></p>
                    </div>
                </div>
            </details>
            <section class="auto-rewrite-history-settings" aria-label="即时意见历史">
                <h4>即时意见历史</h4>
                <label class="auto-rewrite-setting-toggle"><span>显示历史记录按钮</span><input type="checkbox" role="switch" data-quick-history-visible></label>
                <label class="auto-rewrite-setting-toggle"><span>历史记录条数</span><select data-quick-history-limit aria-describedby="auto-rewrite-history-limit-hint">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">${i + 1} 条</option>`).join('')}</select></label>
                <p id="auto-rewrite-history-limit-hint" class="auto-rewrite-model-hint">调低条数会删除各聊天超出上限的旧记录。</p>
                <label class="auto-rewrite-setting-toggle"><span>覆盖草稿前二次确认</span><input type="checkbox" role="switch" data-quick-history-confirm></label>
            </section>
            <p class="auto-rewrite-status" data-status role="status"></p>`;
        root.querySelector('[data-auto]').addEventListener('change', event => { onAuto(event.target.checked); sync(); refresh(); });
        for (const [selector, key] of [
            ['[data-quick-history-visible]', 'showQuickHistory'],
            ['[data-quick-history-limit]', 'quickHistoryLimit'],
            ['[data-quick-history-confirm]', 'confirmQuickHistory'],
        ]) {
            root.querySelector(selector).addEventListener('change', ({ target }) => {
                onQuickHistorySettings({ [key]: target.type === 'checkbox' ? target.checked : Number(target.value) });
                refresh();
            });
        }
        root.querySelector('[data-feedback-library-placeholder]').replaceWith(library.summary());

        const openBtnMenu = (btn, onPick, box = btn, opts = {}) => {
            if (btn.disabled) return;
            const items = JSON.parse(btn.dataset.items || '[]');
            menu.open({ anchor: btn, box, items, value: btn.dataset.value || '', onPick, ...opts });
        };

        for (const btn of root.querySelectorAll('[data-round-preset]')) {
            btn.addEventListener('click', () => openBtnMenu(btn, value => {
                onRoute({ [btn.dataset.roundPreset]: value }); sync();
            }));
        }

        const mainProfileBtn = root.querySelector('[data-main-profile]');
        mainProfileBtn.addEventListener('click', () => openBtnMenu(mainProfileBtn, id => {
            abortForm(root, 'main');
            delete root.dataset.mainModelsMessage;
            onMainProfile(id);
        }));

        const mainModelInput = root.querySelector('[data-main-model]');
        const mainPickerBtn = root.querySelector('[data-main-picker]');
        const mainCombo = mainModelInput.closest('.auto-rewrite-combo');
        const commitMainModel = value => {
            const next = String(value ?? '').trim();
            if (!next || next === getRouting().mainModel) return;
            onMainModel(next);
        };
        const openMainModels = (opts = {}) => {
            openBtnMenu(mainPickerBtn, val => {
                if (!val) return;
                mainModelInput.value = val;
                commitMainModel(val);
            }, mainCombo, opts);
            const route = getRouting();
            if (menu.isOpenFor(mainPickerBtn) && route.mainCanFetch && !route.mainCatalogLoaded
                && !requests.has(`${root.dataset.formId}:main`)) {
                void triggerRefresh(root, 'main', 'mainModelsMessage', onRefreshMainModels);
            }
        };
        mainModelInput.addEventListener('click', () => {
            if (!mainPickerBtn.hidden && !mainPickerBtn.disabled) openMainModels({ keepOpen: true });
        });
        mainModelInput.addEventListener('change', () => commitMainModel(mainModelInput.value));
        mainModelInput.addEventListener('keydown', event => {
            if (event.key === 'ArrowDown' && !mainPickerBtn.hidden && !mainPickerBtn.disabled) {
                event.preventDefault();
                openMainModels();
                return;
            }
            if (event.key !== 'Enter') return;
            event.preventDefault();
            commitMainModel(mainModelInput.value);
        });
        mainPickerBtn.addEventListener('click', () => openMainModels());
        root.querySelector('[data-refresh-main]').addEventListener('click', () => triggerRefresh(root, 'main', 'mainModelsMessage', onRefreshMainModels));

        const profileBtn = root.querySelector('[data-profile]');
        profileBtn.addEventListener('click', () => openBtnMenu(profileBtn, id => {
            abortForm(root, 'rewrite');
            delete root.dataset.modelsMessage;
            onRoute({ profileId: id, model: '' }); sync(); refresh();
        }));

        const rewriteModelInput = root.querySelector('[data-model]');
        const rewritePickerBtn = root.querySelector('[data-model-picker]');
        const rewriteCombo = rewriteModelInput.closest('.auto-rewrite-combo');
        const openRewriteModels = (opts = {}) => {
            openBtnMenu(rewritePickerBtn, val => {
                rewriteModelInput.value = val;
                onRoute({ model: val }); sync();
            }, rewriteCombo, opts);
            const route = getRouting();
            if (menu.isOpenFor(rewritePickerBtn) && route.canFetch && !route.catalogLoaded
                && !requests.has(`${root.dataset.formId}:rewrite`)) {
                void triggerRefresh(root, 'rewrite', 'modelsMessage', onRefreshModels);
            }
        };
        rewriteModelInput.addEventListener('click', () => {
            if (!rewritePickerBtn.hidden && !rewritePickerBtn.disabled) openRewriteModels({ keepOpen: true });
        });
        rewriteModelInput.addEventListener('input', event => {
            onRoute({ model: event.target.value }); sync();
        });
        rewriteModelInput.addEventListener('keydown', event => {
            if (event.key === 'ArrowDown' && !rewritePickerBtn.hidden && !rewritePickerBtn.disabled) {
                event.preventDefault();
                openRewriteModels();
            }
        });
        rewritePickerBtn.addEventListener('click', () => openRewriteModels());
        root.querySelector('[data-refresh-models]').addEventListener('click', () => triggerRefresh(root, 'rewrite', 'modelsMessage', onRefreshModels));

        // Prompt injection handlers
        root.querySelector('[data-inj-enabled]').addEventListener('change', event => {
            const s = getSettings();
            s.rewriterPrompt.enabled = event.target.checked;
            onLibraryChange?.();
            sync();
        });
        for (const btn of root.querySelectorAll('[data-inj-add]')) {
            btn.addEventListener('click', () => {
                const s = getSettings();
                s.rewriterPrompt.enabled = true;
                s.rewriterPrompt.entries.push(createEntryFromTemplate(btn.dataset.injAdd || ''));
                onLibraryChange?.();
                sync();
            });
        }
        const injList = root.querySelector('[data-inj-list]');
        injList.addEventListener('change', event => {
            const item = event.target.closest('[data-inj-id]');
            if (!item) return;
            const entry = getSettings().rewriterPrompt?.entries?.find(e => e.id === item.dataset.injId);
            if (!entry) return;
            const field = event.target.dataset.injField;
            if (field === 'enabled') entry.enabled = event.target.checked;
            else if (field === 'name') entry.name = event.target.value;
            else if (field === 'position') entry.position = event.target.value;
            else if (field === 'role') entry.role = event.target.value;
            else if (field === 'depth') entry.depth = Math.max(0, Math.min(20, Number(event.target.value) || 0));
            else if (field === 'content') entry.content = event.target.value;
            onLibraryChange?.();
            if (field === 'position' || field === 'enabled') sync();
        });
        injList.addEventListener('click', event => {
            const delBtn = event.target.closest('[data-inj-del]');
            if (!delBtn) return;
            const item = delBtn.closest('[data-inj-id]');
            const entries = getSettings().rewriterPrompt?.entries;
            if (!item || !Array.isArray(entries)) return;
            const idx = entries.findIndex(e => e.id === item.dataset.injId);
            if (idx >= 0) {
                entries.splice(idx, 1);
                onLibraryChange?.();
                sync();
            }
        });

        // Ecosystem & Diff handlers
        root.querySelector('[data-open-budget]').addEventListener('click', () => { void openBudgetModal(); });
        root.querySelector('[data-open-diff]').addEventListener('click', () => openDiffModal());
        root.querySelector('[data-mvu-defer]').addEventListener('change', event => {
            onRoute({ deferMvuExtraAnalysis: event.target.checked });
            sync();
        });

        forms.add(root);
        return root;
    };
    const sync = () => {
        const settings = getSettings();
        const route = getRouting();
        const busy = getView().busy;
        library.sync();
        for (const root of forms) {
            const seq = root.dataset.formId;
            root.querySelector('[data-auto]').checked = settings.auto;
            root.querySelector('[data-quick-history-visible]').checked = settings.showQuickHistory;
            root.querySelector('[data-quick-history-limit]').value = String(settings.quickHistoryLimit);
            root.querySelector('[data-quick-history-confirm]').checked = settings.confirmQuickHistory;

            const names = Array.from(document.querySelectorAll('#settings_preset_openai option'), option => option.text);
            for (const btn of root.querySelectorAll('[data-round-preset]')) {
                const selected = settings[btn.dataset.roundPreset] || '';
                const entries = [{ value: '', label: '跟随酒馆当前预设' }, ...names.map(name => ({ value: name, label: name }))];
                if (selected && !names.includes(selected)) entries.push({ value: selected, label: selected, tag: '已删除' });
                setDropdownButton(btn, entries, selected);
                btn.title = selected || '跟随酒馆当前预设';
                btn.disabled = busy || !names.length;
            }

            // Main API group
            const mainProfileBtn = root.querySelector('[data-main-profile]');
            const mainEntries = [
                { value: '', label: '当前手动连接（未选配置）', tag: '' },
                ...route.mainProfiles.map(p => ({ value: p.id, label: p.name, tag: p.api })),
            ];
            if (route.mainProfileId && !mainEntries.some(e => e.value === route.mainProfileId)) {
                mainEntries.push({ value: route.mainProfileId, label: '当前配置', tag: '' });
            }
            setDropdownButton(mainProfileBtn, mainEntries, route.mainProfileId);
            mainProfileBtn.disabled = busy || !route.mainCanProfile;

            const mainModel = root.querySelector('[data-main-model]');
            if (document.activeElement !== mainModel) mainModel.value = route.mainModel;
            mainModel.title = route.mainModel || '选择或输入主模型名称';
            mainModel.placeholder = route.supported ? '选择或输入主模型名称' : '仅聊天补全 API 支持切换主模型';
            mainModel.disabled = busy || !route.mainCanModel;
            const mainPicker = root.querySelector('[data-main-picker]');
            const mainModelItems = route.mainModels.map(m => ({ value: m.id, label: m.id, sub: m.label !== m.id ? m.label : '' }));
            const mainLoading = requests.has(`${seq}:main`);
            if (mainLoading) mainModelItems.push({ value: '__auto_rewrite_loading__', label: '正在读取此 API 的模型…', disabled: true });
            else if (!route.mainCatalogLoaded && root.dataset.mainModelsMessage) mainModelItems.push({ value: '__auto_rewrite_status__', label: root.dataset.mainModelsMessage, disabled: true });
            else if (!mainModelItems.length && route.mainCanFetch) mainModelItems.push({ value: '__auto_rewrite_empty__', label: '打开后自动读取模型列表', disabled: true });
            mainPicker.dataset.items = JSON.stringify(mainModelItems);
            mainPicker.dataset.value = route.mainModel;
            mainPicker.hidden = mainModelItems.length === 0;
            mainPicker.disabled = busy || !route.mainCanModel || mainModelItems.length === 0;
            if (menu.isOpenFor(mainProfileBtn) && mainProfileBtn.disabled) menu.close();
            if (menu.isOpenFor(mainPicker) && mainPicker.disabled) menu.close();
            menu.update({ anchor: mainPicker, items: mainModelItems, value: route.mainModel });

            const mainRefreshBtn = root.querySelector('[data-refresh-main]');
            mainRefreshBtn.disabled = busy || !route.mainCanFetch || mainLoading;
            mainRefreshBtn.classList.toggle('is-loading', mainLoading);
            mainRefreshBtn.querySelector('i').classList.toggle('fa-spin', mainLoading);
            const mainHint = root.querySelector('[data-main-hint]');
            const mainHintText = root.dataset.mainModelsMessage || (!route.mainCanProfile ? '未检测到连接管理扩展，请直接填写模型或前往酒馆 API 面板调整。' : '');
            mainHint.hidden = !mainHintText;
            mainHint.textContent = mainHintText;

            // Rewrite group
            const profileBtn = root.querySelector('[data-profile]');
            const rewriteEntries = [
                { value: '', label: '沿用当前 API', tag: '' },
                ...route.profiles.map(p => ({ value: p.id, label: p.name, tag: p.api })),
            ];
            if (settings.profileId && !rewriteEntries.some(e => e.value === settings.profileId)) {
                rewriteEntries.push({ value: settings.profileId, label: '配置已删除 · 请重新选择', tag: '' });
            }
            setDropdownButton(profileBtn, rewriteEntries, settings.profileId);
            profileBtn.disabled = busy;

            const model = root.querySelector('[data-model]');
            if (document.activeElement !== model) model.value = settings.model;
            model.title = settings.model || route.model || '沿用默认型号，或输入模型名称';
            model.placeholder = route.model ? `默认：${route.model}` : '沿用默认型号，或输入模型名称';
            model.disabled = busy || !route.supported;
            const rewritePicker = root.querySelector('[data-model-picker]');
            const rewriteLoading = requests.has(`${seq}:rewrite`);
            const rewriteModelItems = route.models.length || route.canFetch
                ? [{ value: '', label: '沿用默认模型（不单独指定）', sub: '' }, ...route.models.map(m => ({ value: m.id, label: m.id, sub: m.label !== m.id ? m.label : '' }))]
                : [];
            if (rewriteLoading) rewriteModelItems.push({ value: '__auto_rewrite_loading__', label: '正在读取此 API 的模型…', disabled: true });
            else if (!route.catalogLoaded && root.dataset.modelsMessage) rewriteModelItems.push({ value: '__auto_rewrite_status__', label: root.dataset.modelsMessage, disabled: true });
            rewritePicker.dataset.items = JSON.stringify(rewriteModelItems);
            rewritePicker.dataset.value = settings.model;
            rewritePicker.hidden = rewriteModelItems.length === 0;
            rewritePicker.disabled = busy || !route.supported || rewriteModelItems.length === 0;
            if (menu.isOpenFor(profileBtn) && profileBtn.disabled) menu.close();
            if (menu.isOpenFor(rewritePicker) && rewritePicker.disabled) menu.close();
            menu.update({ anchor: rewritePicker, items: rewriteModelItems, value: settings.model });

            const rewriteRefreshBtn = root.querySelector('[data-refresh-models]');
            rewriteRefreshBtn.disabled = busy || !route.supported || rewriteLoading;
            rewriteRefreshBtn.classList.toggle('is-loading', rewriteLoading);
            rewriteRefreshBtn.querySelector('i').classList.toggle('fa-spin', rewriteLoading);
            root.querySelector('[data-model-hint]').textContent = route.error || (!route.supported
                ? '模型选择支持聊天补全 API；未指定时仍沿用当前连接。'
                : root.dataset.modelsMessage || '');
            root.querySelector('[data-route-summary]').textContent = route.error || settings.model || route.model || '跟随当前模型';

            // Sync Prompt Injection card
            const injSummary = summarizeRewriterPromptStatus(settings);
            root.querySelector('[data-inj-summary]').textContent = injSummary.summaryText;
            const injEnabled = Boolean(settings.rewriterPrompt?.enabled);
            const injEnabledEl = root.querySelector('[data-inj-enabled]');
            injEnabledEl.checked = injEnabled;
            injEnabledEl.disabled = busy;
            const injListEl = root.querySelector('[data-inj-list]');
            injListEl.hidden = !injEnabled;
            const injEntries = settings.rewriterPrompt?.entries || [];
            const activeEl = document.activeElement;
            const editingInjText = injListEl.contains(activeEl)
                && (/^(TEXTAREA|SELECT)$/i.test(activeEl?.tagName) || (activeEl?.tagName === 'INPUT' && activeEl?.type !== 'checkbox'));
            if (!editingInjText) {
                injListEl.innerHTML = injEntries.length ? injEntries.map(entry => `
                    <div class="auto-rewrite-inj-item ${entry.enabled ? '' : 'is-disabled'}" data-inj-id="${escapeHtml(entry.id)}">
                        <div class="auto-rewrite-inj-item-head">
                            <label class="auto-rewrite-quick-toggle"><input type="checkbox" data-inj-field="enabled" ${entry.enabled ? 'checked' : ''} ${busy ? 'disabled' : ''}><span>启用</span></label>
                            <input type="text" class="text_pole auto-rewrite-inj-name" data-inj-field="name" value="${escapeHtml(entry.name)}" placeholder="条目名称" ${busy ? 'disabled' : ''}>
                            <button type="button" class="auto-rewrite-icon-button auto-rewrite-inj-del" data-inj-del title="删除此条" ${busy ? 'disabled' : ''}><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
                        </div>
                        ${entry.enabled ? `
                        <div class="auto-rewrite-inj-meta">
                            <label>位置<select data-inj-field="position" ${busy ? 'disabled' : ''}>
                                <option value="after_all" ${entry.position === 'after_all' ? 'selected' : ''}>全部之后</option>
                                <option value="in_chat" ${entry.position === 'in_chat' ? 'selected' : ''}>聊天内</option>
                                <option value="after_main" ${entry.position === 'after_main' ? 'selected' : ''}>主提示词后</option>
                                <option value="before_main" ${entry.position === 'before_main' ? 'selected' : ''}>主提示词前</option>
                            </select></label>
                            <label>角色<select data-inj-field="role" ${busy ? 'disabled' : ''}>
                                <option value="system" ${entry.role === 'system' ? 'selected' : ''}>system</option>
                                <option value="user" ${entry.role === 'user' ? 'selected' : ''}>user</option>
                                <option value="assistant" ${entry.role === 'assistant' ? 'selected' : ''}>assistant</option>
                            </select></label>
                            ${entry.position === 'in_chat' ? `<label>深度<input type="number" min="0" max="20" data-inj-field="depth" value="${Number(entry.depth) || 0}" ${busy ? 'disabled' : ''}></label>` : ''}
                        </div>
                        <textarea class="text_pole auto-rewrite-inj-content" rows="3" data-inj-field="content" placeholder="输入重写阶段附加提示词（支持宏）…" ${busy ? 'disabled' : ''}>${escapeHtml(entry.content)}</textarea>` : ''}
                    </div>`).join('') : '<p class="auto-rewrite-model-hint">暂无条目，点击上方按钮添加模板或空白条目。</p>';
            }

            // Sync Ecosystem & MVU Defer card
            const eco = getEcosystemCompat ? getEcosystemCompat() : { mvu: false, baibai: false, qqj: false, acu: false };
            const connectedCount = [eco.mvu, eco.baibai, eco.qqj, eco.acu].filter(Boolean).length;
            root.querySelector('[data-eco-summary]').textContent = `${connectedCount}/4 已连接`;
            root.querySelector('[data-eco-connections]').innerHTML = [
                ['MVU', eco.mvu],
                ['柏宝书', eco.baibai],
                ['千千结', eco.qqj],
                ['数据库', eco.acu],
            ].map(([label, ok]) => `<li><b>${label}</b><small class="${ok ? 'is-ok' : ''}">${ok ? '已连接' : '未检测到'}</small></li>`).join('');
            const mvuDeferToggle = root.querySelector('[data-mvu-defer]');
            mvuDeferToggle.checked = Boolean(settings.deferMvuExtraAnalysis);
            mvuDeferToggle.disabled = busy;
            const mvuStatus = getMvuDeferStatus ? getMvuDeferStatus() : null;
            const mvuHint = root.querySelector('[data-mvu-defer-hint]');
            mvuHint.textContent = mvuStatus ? mvuStatus.message : '';
            mvuHint.dataset.state = mvuStatus?.state || '';
        }
        if (bar) bar.querySelector('[data-auto]').checked = settings.auto;
        const showInMagicWand = settings.showInMagicWand !== false;
        if (settingsEntry) {
            const wandToggle = settingsEntry.querySelector('[data-magic-wand-toggle]');
            if (wandToggle) wandToggle.checked = showInMagicWand;
        }
        if (settingsLauncher) {
            settingsLauncher.hidden = !showInMagicWand;
            settingsLauncher.dataset.auto = String(settings.auto);
            settingsLauncher.title = `正文重写设置 · 自动重写${settings.auto ? '已开启' : '已关闭'}`;
        }
    };
    const createSubModal = (title, extraClass = '') => {
        const modal = document.createElement('dialog');
        modal.className = `auto-rewrite-dialog auto-rewrite-submodal ${extraClass}`.trim();
        const heading = document.createElement('div');
        heading.className = 'auto-rewrite-dialog-heading';
        heading.innerHTML = `<div><h3>${escapeHtml(title)}</h3></div><button type="button" class="auto-rewrite-icon-button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
        const body = document.createElement('div');
        body.className = 'auto-rewrite-submodal-body';
        heading.querySelector('button').addEventListener('click', () => modal.close());
        modal.addEventListener('click', event => { if (event.target === modal) modal.close(); });
        modal.append(heading, body);
        document.body.append(modal);
        modal.showModal();
        return { modal, body };
    };

    const openBudgetModal = async () => {
        if (budgetDialog) { budgetDialog.close(); budgetDialog.remove(); budgetDialog = null; }
        const { modal, body } = createSubModal('重写上下文体量体检（全文零截断 · 零 API 消耗）');
        budgetDialog = modal;
        modal.addEventListener('close', () => { if (budgetDialog === modal) budgetDialog = null; modal.remove(); });
        body.innerHTML = '<p class="auto-rewrite-model-hint">正在本地只读汇总当前上下文体量…</p>';
        try {
            const info = await inspectPayloadBudget?.();
            if (!info) { body.innerHTML = '<p class="auto-rewrite-model-hint">无法读取上下文。</p>'; return; }
            const maxSlot = Math.max(1, ...info.slots.map(s => s.chars));
            body.innerHTML = `
                <div class="auto-rewrite-budget-summary">
                    <div class="auto-rewrite-stat-box"><b>${info.totalChars.toLocaleString()} 字</b><span>总输入体量</span></div>
                    <div class="auto-rewrite-stat-box"><b>~${info.estTokens.toLocaleString()} tok</b><span>估算 Token</span></div>
                    <div class="auto-rewrite-stat-box"><b>${info.truncated ? '已按预算截断' : '未截断'}</b><span>maxInputChars = ${info.maxInputChars}</span></div>
                </div>
                <div class="auto-rewrite-budget-section">
                    <h4>各部分体量分布</h4>
                    ${info.slots.map(s => `
                        <div class="auto-rewrite-bar-row">
                            <span>${escapeHtml(s.label)}</span>
                            <div class="auto-rewrite-bar-track"><div class="auto-rewrite-bar-fill" style="width:${Math.round((s.chars / maxSlot) * 100)}%"></div></div>
                            <span>${s.chars.toLocaleString()} 字</span>
                        </div>`).join('')}
                </div>
                ${info.memoryBreakdown?.length ? `
                <div class="auto-rewrite-budget-section">
                    <h4>外部记忆明细（柏宝书 / 千千结 / 数据库 / 扩展槽）</h4>
                    <ul class="auto-rewrite-budget-list">${info.memoryBreakdown.map(m => `<li><b>${escapeHtml(m.label)}</b>：${m.chars.toLocaleString()} 字</li>`).join('')}</ul>
                </div>` : ''}
                ${info.skippedExtSlots?.length ? `
                <div class="auto-rewrite-budget-section">
                    <h4>已自动跳过 / 去重槽位</h4>
                    <ul class="auto-rewrite-budget-list">${info.skippedExtSlots.map(s => `<li><code>${escapeHtml(s.key)}</code>（${s.chars.toLocaleString()} 字）— ${escapeHtml(s.reason)}</li>`).join('')}</ul>
                </div>` : ''}`;
        } catch (err) {
            body.innerHTML = `<p class="auto-rewrite-model-hint">体检失败：${escapeHtml(err?.message || String(err))}</p>`;
        }
    };

    const openDiffModal = (preferredFloorIndex = null) => {
        if (diffDialog) { diffDialog.close(); diffDialog.remove(); diffDialog = null; }
        const floors = getDiffFloors ? getDiffFloors() : [];
        const { modal, body } = createSubModal('多版本逐字对比 (Diff)', 'auto-rewrite-diff-modal');
        diffDialog = modal;
        modal.addEventListener('close', () => { if (diffDialog === modal) diffDialog = null; modal.remove(); });
        if (!floors.length) {
            body.innerHTML = '<p class="auto-rewrite-model-hint">当前聊天还没有包含多个版本（Swipe ≥ 2）的 AI 回复。</p>';
            return;
        }
        let selectedFloor = floors.find(f => f.index === preferredFloorIndex) || floors[0];
        let baseIdx = Math.max(0, selectedFloor.swipes.length - 2);
        let targetIdx = selectedFloor.swipes.length - 1;
        let stripAnalysis = true;
        let foldUnchanged = false;

        const renderDiff = () => {
            const diff = computeTextDiff(selectedFloor.swipes[baseIdx] || '', selectedFloor.swipes[targetIdx] || '', { stripAnalysis });
            const st = diff.stats;
            const rowsHtml = diff.rows.map(row => {
                if (row.kind === 'equal') {
                    return foldUnchanged
                        ? '<div class="auto-rewrite-diff-folded">…（未改动段落已折叠）…</div>'
                        : `<div class="auto-rewrite-diff-para">${escapeHtml(row.baseText)}</div>`;
                }
                const segs = row.segments.map(seg => {
                    const txt = escapeHtml(seg.text);
                    if (seg.type === 'del') return `<del>${txt}</del>`;
                    if (seg.type === 'add') return `<ins>${txt}</ins>`;
                    return txt;
                }).join('');
                return `<div class="auto-rewrite-diff-para">${segs}</div>`;
            }).join('');

            body.innerHTML = `
                <div class="auto-rewrite-diff-toolbar">
                    <div class="auto-rewrite-diff-selects">
                        <select data-diff-floor aria-label="选择楼层">
                            ${floors.map(f => `<option value="${f.index}" ${f.index === selectedFloor.index ? 'selected' : ''}>#${f.index} ${escapeHtml(f.name)} (${f.swipes.length}版)</option>`).join('')}
                        </select>
                        <select data-diff-base aria-label="基准版本">
                            ${selectedFloor.swipes.map((_, i) => `<option value="${i}" ${i === baseIdx ? 'selected' : ''}>版本 v${i + 1}</option>`).join('')}
                        </select>
                        <span>→</span>
                        <select data-diff-target aria-label="对比版本">
                            ${selectedFloor.swipes.map((_, i) => `<option value="${i}" ${i === targetIdx ? 'selected' : ''}>版本 v${i + 1}</option>`).join('')}
                        </select>
                    </div>
                    <div class="auto-rewrite-diff-toggles">
                        <label><input type="checkbox" data-diff-strip ${stripAnalysis ? 'checked' : ''}> 仅看正文</label>
                        <label><input type="checkbox" data-diff-fold ${foldUnchanged ? 'checked' : ''}> 折叠未改动</label>
                    </div>
                </div>
                <div class="auto-rewrite-diff-stats">
                    <span>新增：<b class="is-ins">+${st.addedChars} 字</b></span>
                    <span>删去：<b class="is-del">-${st.removedChars} 字</b></span>
                    <span>净变化：<b>${st.charDelta >= 0 ? '+' : ''}${st.charDelta} 字</b></span>
                    <span>改写率：<b>${st.changePercent}%</b>（${st.changedParagraphs}/${st.totalParagraphs} 段）</span>
                </div>
                <div class="auto-rewrite-diff-box">${rowsHtml || '<p class="auto-rewrite-model-hint">两版内容为空。</p>'}</div>`;

            body.querySelector('[data-diff-floor]').addEventListener('change', e => {
                const next = floors.find(f => f.index === Number(e.target.value));
                if (next) {
                    selectedFloor = next;
                    baseIdx = Math.max(0, next.swipes.length - 2);
                    targetIdx = next.swipes.length - 1;
                    renderDiff();
                }
            });
            body.querySelector('[data-diff-base]').addEventListener('change', e => { baseIdx = Number(e.target.value); renderDiff(); });
            body.querySelector('[data-diff-target]').addEventListener('change', e => { targetIdx = Number(e.target.value); renderDiff(); });
            body.querySelector('[data-diff-strip]').addEventListener('change', e => { stripAnalysis = e.target.checked; renderDiff(); });
            body.querySelector('[data-diff-fold]').addEventListener('change', e => { foldUnchanged = e.target.checked; renderDiff(); });
        };
        renderDiff();
    };

    const openSettings = () => {
        if (dialog) { dialog.focus(); return; }
        dialog = document.createElement('dialog');
        dialog.className = 'auto-rewrite-dialog';
        dialog.id = 'auto-rewrite-settings-dialog';
        dialog.setAttribute('aria-label', '正文重写设置');
        const heading = document.createElement('div');
        heading.className = 'auto-rewrite-dialog-heading';
        heading.innerHTML = '<div><h3>重写设置</h3></div><button type="button" class="auto-rewrite-icon-button" aria-label="关闭设置"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
        const form = controls();
        const activeDialog = dialog;
        let backdropPressed = false;
        const isBackdrop = event => {
            if (event.target !== activeDialog) return false;
            const bounds = activeDialog.getBoundingClientRect();
            return event.clientX < bounds.left || event.clientX > bounds.right
                || event.clientY < bounds.top || event.clientY > bounds.bottom;
        };
        activeDialog.addEventListener('pointerdown', event => { backdropPressed = event.button === 0 && isBackdrop(event); });
        activeDialog.addEventListener('pointercancel', () => { backdropPressed = false; });
        activeDialog.addEventListener('click', event => {
            const dismiss = backdropPressed && isBackdrop(event);
            backdropPressed = false;
            if (dismiss) activeDialog.close();
        });
        heading.querySelector('button').addEventListener('click', () => dialog?.close());
        dialog.append(heading, form);
        dialog.addEventListener('cancel', event => { if (menu.isOpen()) { event.preventDefault(); menu.close(); } });
        dialog.addEventListener('close', () => {
            menu.close(); abortForm(form); forms.delete(form); activeDialog.remove();
            if (dialog === activeDialog) {
                dialog = null;
                settingsLauncher?.setAttribute('aria-expanded', 'false');
                settingsEntry?.querySelector('button').setAttribute('aria-expanded', 'false');
            }
        });
        document.body.append(dialog);
        sync();
        refresh();
        dialog.showModal();
        settingsLauncher?.setAttribute('aria-expanded', 'true');
        settingsEntry?.querySelector('button').setAttribute('aria-expanded', 'true');
    };
    const mountQuickBox = box => {
        const formSheld = document.getElementById('form_sheld');
        if (formSheld) {
            if (box.parentElement !== formSheld || formSheld.firstElementChild !== box) {
                formSheld.prepend(box);
            }
            return;
        }
        const chat = document.getElementById('chat');
        if (chat?.parentElement) {
            if (box.previousElementSibling !== chat) chat.after(box);
            return;
        }
        if (!box.isConnected) document.body.append(box);
    };
    let quickBoxChatKey, quickBoxHistory;
    const ensureQuickBox = () => {
        if (quickBox) {
            mountQuickBox(quickBox);
            return quickBox;
        }
        const box = document.createElement('div');
        box.className = 'auto-rewrite-quick-box';
        box.dataset.quickBox = '';
        box.hidden = true;
        box.innerHTML = `<div class="auto-rewrite-quick-body">
            <textarea class="auto-rewrite-quick-input" rows="1" placeholder="输入即时修改意见…（Ctrl+Enter 立即重写）" aria-label="即时修改意见" data-quick-input></textarea>
            <div class="auto-rewrite-quick-actions">
                <button type="button" class="auto-rewrite-quick-mode auto-rewrite-quick-history" data-quick-history aria-label="最近意见" title="最近意见" aria-expanded="false" aria-controls="auto-rewrite-quick-history" hidden><i class="fa-solid fa-clock" aria-hidden="true"></i></button>
                <button type="button" class="auto-rewrite-quick-mode" data-quick-mode data-mode="append" title="点击切换：追加到常驻意见末尾 / 仅使用本条即时意见">追加</button>
                <button type="button" class="auto-rewrite-primary auto-rewrite-quick-run" data-quick-run title="按当前即时修改意见立即重写"><i class="fa-solid fa-play" aria-hidden="true"></i><span>立即重写</span></button>
            </div>
        </div><div id="auto-rewrite-quick-history" class="auto-rewrite-quick-history-list" role="group" aria-label="最近意见" hidden></div>`;
        const quickInput = box.querySelector('[data-quick-input]');
        const historyButton = box.querySelector('[data-quick-history]');
        const historyList = box.querySelector('.auto-rewrite-quick-history-list');
        historyButton.addEventListener('click', () => {
            if (!historyList.hidden) {
                historyList.hidden = true;
                historyButton.setAttribute('aria-expanded', 'false');
                return;
            }
            const entries = (shown?.quick?.history ?? []).map(entry => {
                const button = document.createElement('button');
                button.type = 'button';
                button.title = entry.text;
                const text = document.createElement('span');
                text.textContent = entry.text;
                const mode = document.createElement('small');
                mode.textContent = entry.mode === 'replace' ? '仅用' : '追加';
                button.append(text, mode);
                button.addEventListener('click', () => {
                    const selectedChat = quickBoxChatKey;
                    const canApply = view => !disposed && view.reply?.key === selectedChat
                        && view.quick?.open && !view.busy && getSettings().showQuickHistory
                        && view.quick.history.includes(entry);
                    const view = getView();
                    if (!canApply(view) || quickHistoryDialog?.open) return;
                    const current = view.quick;
                    const apply = () => {
                        historyList.hidden = true;
                        historyButton.setAttribute('aria-expanded', 'false');
                        onQuickChange?.({ text: entry.text, mode: entry.mode });
                        quickInput.focus();
                    };
                    if (!getSettings().confirmQuickHistory || !current.text.trim()
                        || (current.text === entry.text && current.mode === entry.mode)) {
                        apply();
                        return;
                    }
                    const { modal, body } = createSubModal('替换即时意见？', 'auto-rewrite-history-confirm');
                    quickHistoryDialog = modal;
                    modal.setAttribute('aria-label', '替换即时意见？');
                    body.innerHTML = `<p>用这条历史意见替换当前草稿？</p>
                        <div class="auto-rewrite-history-confirm-actions">
                            <button type="button" data-cancel>取消</button>
                            <button type="button" class="is-primary" data-replace>替换</button>
                        </div>`;
                    const cancel = body.querySelector('[data-cancel]');
                    cancel.addEventListener('click', () => modal.close());
                    body.querySelector('[data-replace]').addEventListener('click', () => {
                        if (!modal.open) return;
                        modal.close();
                        const latest = getView();
                        if (canApply(latest) && latest.quick.revision === current.revision) apply();
                    });
                    modal.addEventListener('close', () => {
                        if (quickHistoryDialog === modal) quickHistoryDialog = null;
                        modal.remove();
                    });
                    cancel.focus();
                });
                return button;
            });
            historyList.replaceChildren(...entries);
            historyList.hidden = false;
            historyButton.setAttribute('aria-expanded', 'true');
        });
        box.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || historyList.hidden) return;
            event.preventDefault();
            event.stopPropagation();
            historyList.hidden = true;
            historyButton.setAttribute('aria-expanded', 'false');
            historyButton.focus();
        }, true);
        quickInput.addEventListener('input', () => {
            resizeQuickInput(quickInput);
            onQuickChange?.({ text: quickInput.value });
        });
        quickInput.addEventListener('keydown', event => {
            event.stopPropagation();
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                const runBtn = box.querySelector('[data-quick-run]');
                if (!runBtn.disabled) onRewrite(shown?.reply);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                onQuickChange?.({ open: false });
            }
        });
        box.querySelector('[data-quick-mode]').addEventListener('click', () => {
            const nextMode = shown?.quick?.mode === 'replace' ? 'append' : 'replace';
            onQuickChange?.({ mode: nextMode });
        });
        box.querySelector('[data-quick-run]').addEventListener('click', () => onRewrite(shown?.reply));
        mountQuickBox(box);
        quickBox = box;
        return box;
    };
    const makeBar = () => {
        const root = document.createElement('div');
        root.className = 'auto-rewrite-actions';
        root.setAttribute('role', 'group');
        root.setAttribute('aria-label', '正文重写');
        root.innerHTML = `<div class="auto-rewrite-row"><div class="auto-rewrite-main">
            <button type="button" class="auto-rewrite-primary" data-rewrite><i class="fa-solid fa-pen-nib" aria-hidden="true"></i><span>重写正文</span></button>
            <button type="button" class="auto-rewrite-quick-trigger" data-quick-toggle aria-expanded="false" title="展开或收起本轮即时修改意见"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i><span>即时意见</span><span class="auto-rewrite-quick-dot" data-quick-dot hidden></span></button>
            <div class="auto-rewrite-meta" hidden>
                <i class="fa-solid fa-circle-notch auto-rewrite-indicator" aria-hidden="true" hidden></i>
                <span data-caption role="status"></span><span class="auto-rewrite-time" data-time></span>
            </div>
            <button type="button" data-jump><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span>查看原稿</span></button>
            <button type="button" data-diff hidden title="多版本逐字对比 (Diff)"><i class="fa-solid fa-code-compare" aria-hidden="true"></i><span>对比</span></button>
        </div>
        <div class="auto-rewrite-buttons">
            <label class="auto-rewrite-quick-toggle" title="生成结束后自动重写一次"><input type="checkbox" role="switch" aria-label="自动重写" data-auto><span>自动重写</span></label>
            <button type="button" class="auto-rewrite-icon-button" data-settings title="重写设置" aria-label="重写设置" aria-haspopup="dialog"><i class="fa-solid fa-sliders" aria-hidden="true"></i></button>
        </div></div>`;
        root.querySelector('[data-rewrite]').addEventListener('click', () => onRewrite(shown?.reply));
        root.querySelector('[data-quick-toggle]').addEventListener('click', () => {
            const nextOpen = !shown?.quick?.open;
            onQuickChange?.({ open: nextOpen });
            if (nextOpen) requestAnimationFrame(() => {
                const box = ensureQuickBox();
                const quickInput = box.querySelector('[data-quick-input]');
                resizeQuickInput(quickInput);
                quickInput.focus();
            });
        });
        root.querySelector('[data-jump]').addEventListener('click', () => {
            if (shown?.busy) void onVersions();
            else onJump(shown?.reply, shown?.link?.target);
        });
        root.querySelector('[data-diff]').addEventListener('click', () => openDiffModal(shown?.reply?.index));
        root.querySelector('[data-auto]').addEventListener('change', event => { onAuto(event.target.checked); sync(); refresh(); });
        root.querySelector('[data-settings]').addEventListener('click', openSettings);
        return root;
    };
    const resizeQuickInput = quickInput => {
        if (!quickInput) return;
        quickInput.style.height = 'auto';
        quickInput.style.height = `${quickInput.scrollHeight + 2}px`;
        quickInput.style.overflowY = 'hidden';
    };
    function render() {
        if (disposed) return;
        const view = getView();
        shown = view;
        sync();
        for (const root of forms) {
            const node = root.querySelector('[data-status]');
            if (node.textContent !== view.status) node.textContent = view.status;
        }
        const host = view.reply && document.querySelector(`#chat > .mes[mesid="${view.reply.index}"]`);
        if (bar?.parentElement && bar.parentElement !== host) {
            bar.remove();
        }
        if (!host) {
            quickHistoryDialog?.close();
            if (quickBox) {
                quickBox.hidden = true;
                quickBox.querySelector('.auto-rewrite-quick-history-list').hidden = true;
                quickBox.querySelector('[data-quick-history]').setAttribute('aria-expanded', 'false');
            }
            inlineNetworkLabel?.classList.remove('auto-rewrite-inline-network');
            inlineNetworkLabel = null;
            clearInterval(clock);
            clock = null;
            return;
        }
        if (!bar) {
            bar = makeBar();
            toolbarObserver.observe(bar);
            const row = bar.querySelector('.auto-rewrite-row');
            if (row) toolbarObserver.observe(row);
        }
        const mountedNewHost = bar.parentElement !== host;
        if (mountedNewHost) {
            host.append(bar);
        }
        bar.dataset.busy = String(view.busy);
        const enteredBusy = view.busy && !wasBusy;
        wasBusy = view.busy;
        if (enteredBusy || mountedNewHost) {
            requestAnimationFrame(() => ensureBarVisible(true));
            setTimeout(() => ensureBarVisible(true), 120);
            setTimeout(() => ensureBarVisible(true), 320);
            setTimeout(() => ensureBarVisible(true), 600);
        } else if (view.busy) {
            requestAnimationFrame(() => ensureBarVisible(false));
        }

        const button = bar.querySelector('[data-rewrite]');
        button.hidden = view.busy;
        button.disabled = view.busy || view.waiting || !view.canRewrite;
        button.querySelector('span').textContent = view.link ? '再写一版' : '重写正文';
        button.classList.toggle('auto-rewrite-primary', !view.link);
        button.title = view.waiting
            ? '等待保存完成后自动开始重写'
            : ((view.blocker && view.blocker !== '正在保存聊天') ? view.blocker : view.composerBusy ? '请先发送或清空输入框中的草稿与附件' : `重写当前第 ${view.reply.swipeId + 1} 版`);

        // This status is optional on upstream SillyTavern. Its label is replaced
        // per request, so the label from the initial reply cannot enter this row.
        const transportLabel = view.receiving && view.showNetworkStatus
            ? document.querySelector('#generation_network_status:not([hidden]) > [role="status"]') : null;
        const networkLabel = transportLabel !== view.networkLabelAtStart ? transportLabel : null;
        if (networkLabel !== inlineNetworkLabel) {
            inlineNetworkLabel?.classList.remove('auto-rewrite-inline-network');
            networkLabel?.classList.add('auto-rewrite-inline-network');
            inlineNetworkLabel = networkLabel;
        }
        const networkPhase = networkLabel?.textContent;
        const phase = networkPhase === '请求已发出，等待上游响应' ? '等待模型响应' : networkPhase;
        const caption = view.busy
            ? phase ? `重写 · ${phase}` : view.receiving ? '正在重写' : view.status
            : view.waiting
                ? (view.waitingReason === '正在保存聊天' ? '等待保存完成，随后自动重写…' : '等待当前操作完成，随后自动重写…')
                : view.blocker || (view.link?.original ? '原稿' : view.stopped ? '已停止，重写稿已保留' : view.link ? '重写稿' : '');
        const meta = bar.querySelector('.auto-rewrite-meta');
        meta.hidden = !caption;
        meta.dataset.passive = String(!view.busy && !view.waiting && !view.blocker && !view.stopped);
        const indicator = meta.querySelector('.auto-rewrite-indicator');
        indicator.hidden = (!view.busy && !view.waiting) || view.cancelled || view.stopping;
        const captionEl = meta.querySelector('[data-caption]');
        if (captionEl.textContent !== caption) captionEl.textContent = caption;
        const jump = bar.querySelector('[data-jump]');
        jump.hidden = view.busy ? !view.canBrowse : !view.link;
        jump.disabled = !view.busy && !view.idle;
        jump.querySelector('span').textContent = view.busy ? '版本' : view.link?.label ?? '查看原稿';
        jump.querySelector('i').className = `fa-solid ${view.busy ? 'fa-book-open' : 'fa-clock-rotate-left'}`;
        jump.title = view.busy ? '查看历史版本，后台继续重写' : '切换正文版本';
        const diffBtn = bar.querySelector('[data-diff]');
        const hasMultiSwipes = Array.isArray(view.reply?.message?.swipes) && view.reply.message.swipes.length >= 2;
        diffBtn.hidden = view.busy || !hasMultiSwipes;
        bar.querySelector('[data-auto]').checked = getSettings().auto;
        const quick = view.quick ?? { text: '', mode: 'append', open: false };
        const quickOpen = Boolean(quick.open) && !view.busy;
        const hasQuickText = Boolean(quick.text.trim());
        const quickToggle = bar.querySelector('[data-quick-toggle]');
        quickToggle.hidden = view.busy;
        quickToggle.setAttribute('aria-expanded', String(quickOpen));
        quickToggle.classList.toggle('is-active', quickOpen || hasQuickText);
        bar.querySelector('[data-quick-dot]').hidden = !hasQuickText;
        if (quickOpen || quickBox) {
            const box = ensureQuickBox();
            box.hidden = !quickOpen;
            const historyButton = box.querySelector('[data-quick-history]');
            historyButton.hidden = !getSettings().showQuickHistory || !quick.history?.length;
            if (!quickOpen || historyButton.hidden || quickBoxChatKey !== view.reply.key || quickBoxHistory !== quick.history) {
                quickHistoryDialog?.close();
                box.querySelector('.auto-rewrite-quick-history-list').hidden = true;
                historyButton.setAttribute('aria-expanded', 'false');
            }
            quickBoxChatKey = view.reply.key;
            quickBoxHistory = quick.history;
            const quickInput = box.querySelector('[data-quick-input]');
            if (quickInput.value !== quick.text) {
                quickInput.value = quick.text;
            }
            if (quickOpen) {
                resizeQuickInput(quickInput);
            }
            quickInput.disabled = view.busy;
            const quickModeBtn = box.querySelector('[data-quick-mode]');
            const isReplace = quick.mode === 'replace';
            quickInput.placeholder = isReplace
                ? '仅用模式：请填写本轮修改意见…（Ctrl+Enter 重写）'
                : '输入即时修改意见…（Ctrl+Enter 立即重写）';
            quickModeBtn.dataset.mode = isReplace ? 'replace' : 'append';
            quickModeBtn.textContent = isReplace ? '仅用' : '追加';
            quickModeBtn.title = isReplace
                ? '当前：仅用（只发送这条即时意见，跳过常驻意见库）。点击切换为「追加」'
                : '当前：追加（保留常驻意见，并把这条即时意见以最高优先级附在末尾）。点击切换为「仅用」';
            quickModeBtn.disabled = view.busy;
            const quickRunBtn = box.querySelector('[data-quick-run]');
            const needText = isReplace && !hasQuickText;
            quickRunBtn.disabled = view.busy || view.waiting || !view.canRewrite || needText;
            quickRunBtn.title = needText
                ? '「仅用」模式下请先输入即时修改意见'
                : (view.waiting ? '等待保存完成后自动开始重写' : ((view.blocker && view.blocker !== '正在保存聊天') ? view.blocker : view.composerBusy ? '请先发送或清空输入框中的草稿与附件' : '按当前即时修改意见立即重写（Ctrl+Enter）'));
        }
        const timing = view.timing;
        const time = bar.querySelector('[data-time]');
        const elapsed = timing ? duration((timing.finishedAt ?? Date.now()) - timing.rewriteStartedAt) : '';
        time.hidden = !view.busy || !elapsed;
        if (time.textContent !== elapsed) time.textContent = elapsed;
        const route = getRouting();
        const rewriteText = route.error || `${route.label} · ${route.model || '默认模型'}`;
        const swipeCount = view.reply.message.swipes?.length || 1;
        meta.title = [
            `第 ${view.reply.swipeId + 1}/${swipeCount} 版`,
            networkPhase || caption,
            elapsed && `重写用时 ${elapsed}`,
            networkLabel?.nextElementSibling?.textContent.replace(/^ · [^·]+(?: · |$)/, ''),
            `重写模型：${rewriteText}`,
        ].filter(Boolean).join('\n');
        if (view.busy && !clock) clock = setInterval(refresh, 1000);
        if (!view.busy && clock) { clearInterval(clock); clock = null; }
        if (!view.idle && !view.busy && !poll) poll = setTimeout(() => { poll = null; refresh(); }, 200);
    }
    function install() {
        const settingsTarget = document.querySelector('#extensions_settings2') ?? document.querySelector('#extensions_settings');
        if (!settingsEntry && settingsTarget) {
            settingsEntry = document.createElement('div');
            settingsEntry.id = 'auto-rewrite-settings-entry';
            settingsEntry.className = 'extension_container auto-rewrite-entry';
            settingsEntry.innerHTML = `<div class="auto-rewrite-entry-head">
                <span class="auto-rewrite-entry-icon"><i class="fa-solid fa-pen-nib" aria-hidden="true"></i></span>
                <span class="auto-rewrite-entry-title">正文重写</span>
                <button type="button" class="menu_button auto-rewrite-entry-button" aria-label="打开正文重写设置" aria-haspopup="dialog" aria-expanded="false" aria-controls="auto-rewrite-settings-dialog"><i class="fa-solid fa-sliders" aria-hidden="true"></i><span>设置</span></button>
            </div>
            <label class="auto-rewrite-entry-switch">
                <span>在魔棒菜单显示</span>
                <input type="checkbox" role="switch" data-magic-wand-toggle aria-label="在魔棒菜单显示重写设置">
            </label>`;
            settingsEntry.querySelector('button').addEventListener('click', openSettings);
            settingsEntry.querySelector('[data-magic-wand-toggle]').addEventListener('change', event => {
                onMagicWandToggle?.(event.target.checked);
                sync();
            });
            settingsTarget.append(settingsEntry);
        }
        const toolsMenu = document.getElementById('extensionsMenu');
        if (!settingsLauncher && toolsMenu) {
            settingsLauncher = document.createElement('button');
            settingsLauncher.type = 'button';
            settingsLauncher.id = 'auto-rewrite-settings-menu';
            settingsLauncher.className = 'list-group-item flex-container flexGap5';
            settingsLauncher.setAttribute('aria-label', '打开正文重写设置');
            settingsLauncher.setAttribute('aria-haspopup', 'dialog');
            settingsLauncher.setAttribute('aria-expanded', 'false');
            settingsLauncher.setAttribute('aria-controls', 'auto-rewrite-settings-dialog');
            settingsLauncher.innerHTML = '<i class="fa-solid fa-sliders extensionsMenuExtensionButton" aria-hidden="true"></i><span>重写设置</span>';
            settingsLauncher.addEventListener('click', openSettings);
            toolsMenu.append(settingsLauncher);
        }
        const chat = document.getElementById('chat');
        if (!observer && chat) {
            observer = new MutationObserver(() => { onMutation(); refresh(); });
            observer.observe(chat, { childList: true });
        }
        if (!chatResizeObserver && chat) {
            chatResizeObserver = new ResizeObserver(() => {
                ensureBarVisible(Boolean(shown?.busy));
            });
            chatResizeObserver.observe(chat);
        }
        sync(); refresh();
    }
    return { install, refresh, sync, openSettings, openLibrary: library.open, dispose() {
        disposed = true;
        library.dispose();
        document.removeEventListener('visibilitychange', onVisibility);
        observer?.disconnect();
        chatResizeObserver?.disconnect();
        toolbarObserver.disconnect();
        if (frame) cancelAnimationFrame(frame);
        clearTimeout(poll); clearInterval(clock);
        menu.destroy();
        for (const request of requests.values()) request.abort();
        requests.clear();
        inlineNetworkLabel?.classList.remove('auto-rewrite-inline-network');
        dialog?.close(); budgetDialog?.close(); diffDialog?.close(); quickHistoryDialog?.close(); settingsLauncher?.remove(); settingsEntry?.remove(); bar?.remove(); quickBox?.remove(); forms.clear();
    } };
}
