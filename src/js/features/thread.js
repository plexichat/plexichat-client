

// --- Slowmode (legacy) ---
export async function showThreadSlowmodeDialog(channelOrThreadId) {
    const isChannel = AppState.currentServer && AppState.channels[AppState.currentServer.id]?.some(
        c => String(c.id) === String(channelOrThreadId)
    );
    let currentMs = 0;
    if (isChannel) {
        const current = await PlexiAPI.getChannelSlowmode(channelOrThreadId);
        currentMs = current?.slowmode_seconds ? current.slowmode_seconds * 1000 : 0;
    } else {
        const current = await PlexiAPI.getThreadSlowmode(channelOrThreadId);
        currentMs = current?.slowmode?.interval_ms || 0;
    }
    const intervals = [
        { label: 'Off', ms: 0 },
        { label: '5 seconds', ms: 5000 },
        { label: '10 seconds', ms: 10000 },
        { label: '30 seconds', ms: 30000 },
        { label: '1 minute', ms: 60000 },
        { label: '5 minutes', ms: 300000 },
        { label: '15 minutes', ms: 900000 },
        { label: '1 hour', ms: 3600000 },
    ];
    const items = intervals.map(i => ({
        label: i.label,
        icon: i.ms === currentMs ? 'check' : undefined,
        action: `slowmode_${i.ms}`,
        handler: async () => {
            let result;
            if (isChannel) result = await PlexiAPI.setChannelSlowmode(channelOrThreadId, Math.floor(i.ms / 1000));
            else result = await PlexiAPI.setThreadSlowmode(channelOrThreadId, i.ms);
            if (result.error) window.showToast('Failed: ' + result.error.message, 'error');
            else window.showToast(`Slowmode set to ${i.label}`, 'success');
        }
    }));
    if (typeof ContextMenu !== 'undefined') ContextMenu.show(window.innerWidth / 2 - 100, window.innerHeight / 2 - 100, items);
}

// --- Full Threads UI ---
const _threadsCache = {}; // channelId -> threads[]
let _activeThreadId = null;

export async function fetchThreadsForChannel(channelId) {
    if (!channelId) return [];
    try {
        const res = await PlexiAPI.listChannelThreads(channelId);
        if (res.error) return [];
        const list = Array.isArray(res) ? res : (res.threads || res.results || []);
        _threadsCache[String(channelId)] = list;
        // cache to AppState for live-update
        AppState.threads = AppState.threads || {};
        AppState.threads[String(channelId)] = list;
        return list;
    } catch { return []; }
}

export function getCachedThreads(channelId) {
    return _threadsCache[String(channelId)] || (AppState.threads && AppState.threads[String(channelId)]) || [];
}

export async function showThreadsPane() {
    const channelId = AppState.currentChannel?.id;
    if (!channelId) { window.showToast('Select a channel first', 'error'); return; }
    let pane = document.getElementById('threads-pane');
    if (!pane) {
        pane = document.createElement('aside');
        pane.id = 'threads-pane';
        pane.className = 'threads-pane';
        pane.innerHTML = `
            <div class="threads-pane-header">
                <h3>Threads</h3>
                <div style="display:flex;gap:6px">
                    <button class="icon-btn" id="threads-create-btn" title="New thread"><i class="ph ph-plus"></i></button>
                    <button class="icon-btn" id="threads-close-btn" title="Close"><i class="ph ph-x"></i></button>
                </div>
            </div>
            <div id="threads-list" class="threads-list"></div>
            <div class="threads-pane-footer"><button id="threads-archived-toggle" class="btn btn-secondary btn-sm">Show archived</button></div>
        `;
        document.querySelector('.app-container')?.appendChild(pane);
        pane.querySelector('#threads-close-btn').addEventListener('click', () => pane.classList.remove('open'));
        pane.querySelector('#threads-create-btn').addEventListener('click', () => showCreateThreadModal());
        pane.querySelector('#threads-archived-toggle').addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const showingArchived = btn.dataset.mode === 'archived';
            if (showingArchived) { btn.dataset.mode=''; btn.textContent='Show archived'; renderThreadsList(getCachedThreads(channelId)); }
            else {
                btn.dataset.mode='archived';
                btn.textContent='Show active';
                const res = await PlexiAPI.listArchivedThreads(channelId);
                const list = Array.isArray(res) ? res : (res.results||[]);
                renderThreadsList(list, true);
            }
        });
    }
    pane.classList.add('open');
    const listEl = pane.querySelector('#threads-list');
    listEl.innerHTML = '<div class="empty-state"><p>Loading threads…</p></div>';
    const threads = await fetchThreadsForChannel(channelId);
    renderThreadsList(threads);
}

function renderThreadsList(threads, archived=false) {
    const el = document.getElementById('threads-list');
    if (!el) return;
    if (!threads || threads.length===0) {
        el.innerHTML = `<div class="empty-state"><p>${archived?'No archived threads':'No threads yet. Create one!'}</p></div>`;
        return;
    }
    el.innerHTML = threads.map(t => {
        const state = t.state || (t.locked?'locked':'active');
        const count = t.message_count ?? 0;
        return `<div class="thread-row" data-thread-id="${t.id}">
            <div class="thread-row-main">
                <span class="thread-name">${window.escapeHtml(t.name||'Untitled')}</span>
                <span class="thread-meta">${window.escapeHtml(state)} · ${count} msgs</span>
            </div>
            <span class="thread-chevron"><i class="ph ph-caret-right"></i></span>
        </div>`;
    }).join('');
    el.querySelectorAll('.thread-row').forEach(row => row.addEventListener('click', () => openThread(row.dataset.threadId)));
}

export async function showCreateThreadModal(parentMessageId=null) {
    const channelId = AppState.currentChannel?.id;
    if (!channelId) { window.showToast('Select a channel first','error'); return; }
    let modal = document.getElementById('create-thread-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id='create-thread-modal'; modal.className='modal hidden';
        modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>New Thread</h2><button class="close-btn" data-close>&times;</button></div><div class="modal-body"><div class="form-group"><label>Thread name</label><input id="thread-name-input" class="form-input" maxlength="100" placeholder="Discussion topic"></div><div class="form-group"><label>Type</label><select id="thread-type-select" class="form-input"><option value="public">Public (everyone in channel)</option><option value="private">Private (invite only)</option></select></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button id="thread-create-confirm" class="btn btn-primary">Create</button></div></div>`;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', ()=>modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click', ()=>modal.classList.add('hidden')));
    }
    modal.querySelector('#thread-name-input').value = '';
    modal.classList.remove('hidden');
    modal.querySelector('#thread-name-input').focus();
    const confirm = modal.querySelector('#thread-create-confirm');
    const handler = async () => {
        const name = modal.querySelector('#thread-name-input').value.trim();
        if (!name) { window.showToast('Name required','error'); return; }
        const type = modal.querySelector('#thread-type-select').value;
        confirm.disabled=true; confirm.textContent='Creating…';
        try {
            const res = await PlexiAPI.createThread(channelId, { name, thread_type:type, parent_message_id: parentMessageId });
            if (res.error) throw new Error(res.error.message);
            modal.classList.add('hidden');
            window.showToast('Thread created','success');
            await fetchThreadsForChannel(channelId);
            renderThreadsList(getCachedThreads(channelId));
            if (res.id) openThread(res.id);
        } catch(e){ window.showToast('Failed: '+e.message,'error'); }
        finally { confirm.disabled=false; confirm.textContent='Create'; confirm.removeEventListener('click', handler); }
    };
    // remove old listener by cloning
    const newConfirm = confirm.cloneNode(true);
    confirm.parentNode.replaceChild(newConfirm, confirm);
    newConfirm.addEventListener('click', handler);
}

export async function openThread(threadId) {
    _activeThreadId = String(threadId);
    let drawer = document.getElementById('thread-drawer');
    if (!drawer) {
        drawer = document.createElement('aside');
        drawer.id='thread-drawer'; drawer.className='thread-drawer';
        drawer.innerHTML = `
            <div class="thread-drawer-header">
                <button class="icon-btn" id="thread-back-btn"><i class="ph ph-arrow-left"></i></button>
                <h3 id="thread-title">Thread</h3>
                <button class="icon-btn" id="thread-close-btn"><i class="ph ph-x"></i></button>
            </div>
            <div id="thread-messages" class="thread-messages"></div>
            <form id="thread-form" class="thread-form"><input id="thread-input" class="form-input" placeholder="Reply in thread…" autocomplete="off"><button type="submit" class="btn btn-primary">Send</button></form>
            <div class="thread-actions-bar">
                <button id="thread-join-btn" class="btn btn-secondary btn-sm">Join</button>
                <button id="thread-leave-btn" class="btn btn-secondary btn-sm">Leave</button>
                <button id="thread-archive-btn" class="btn btn-secondary btn-sm">Archive</button>
                <button id="thread-lock-btn" class="btn btn-secondary btn-sm">Lock</button>
                <button id="thread-delete-btn" class="btn btn-danger btn-sm">Delete</button>
            </div>
        `;
        document.querySelector('.app-container')?.appendChild(drawer);
        drawer.querySelector('#thread-close-btn').addEventListener('click', ()=>drawer.classList.remove('open'));
        drawer.querySelector('#thread-back-btn').addEventListener('click', ()=>drawer.classList.remove('open'));
        drawer.querySelector('#thread-form').addEventListener('submit', async (e)=>{
            e.preventDefault();
            const inp = drawer.querySelector('#thread-input');
            const text = inp.value.trim(); if (!text) return;
            inp.value='';
            try { await PlexiAPI.sendThreadMessage(_activeThreadId, text); await refreshThreadMessages(); } catch(err){ window.showToast('Send failed: '+err.message,'error'); }
        });
        drawer.querySelector('#thread-join-btn').addEventListener('click', async ()=>{ await PlexiAPI.joinThread(_activeThreadId); window.showToast('Joined','success'); });
        drawer.querySelector('#thread-leave-btn').addEventListener('click', async ()=>{ await PlexiAPI.leaveThread(_activeThreadId); window.showToast('Left','info'); drawer.classList.remove('open'); });
        drawer.querySelector('#thread-archive-btn').addEventListener('click', async ()=>{ await PlexiAPI.archiveThread(_activeThreadId); window.showToast('Archived','success'); await fetchThreadsForChannel(AppState.currentChannel?.id); renderThreadsList(getCachedThreads(AppState.currentChannel?.id)); });
        drawer.querySelector('#thread-lock-btn').addEventListener('click', async ()=>{ await PlexiAPI.lockThread(_activeThreadId); window.showToast('Locked','success'); });
        drawer.querySelector('#thread-delete-btn').addEventListener('click', async ()=>{
            if (!confirm('Delete this thread?')) return;
            await PlexiAPI.deleteThread(_activeThreadId); window.showToast('Deleted','success'); drawer.classList.remove('open');
            await fetchThreadsForChannel(AppState.currentChannel?.id); renderThreadsList(getCachedThreads(AppState.currentChannel?.id));
        });
    }
    drawer.classList.add('open');
    drawer.querySelector('#thread-title').textContent = 'Thread '+String(threadId).slice(-6);
    // fetch details + messages
    try {
        const t = await PlexiAPI.getThread(threadId);
        if (!t.error) drawer.querySelector('#thread-title').textContent = t.name || t.title || 'Thread';
    } catch {}
    await refreshThreadMessages();
}

async function refreshThreadMessages() {
    if (!_activeThreadId) return;
    const container = document.getElementById('thread-messages');
    if (!container) return;
    container.innerHTML = '<div class="empty-state"><p>Loading…</p></div>';
    try {
        const res = await PlexiAPI.getThreadMessages(_activeThreadId, {limit:50});
        const msgs = Array.isArray(res) ? res : (res.messages||res.results||[]);
        if (msgs.length===0) { container.innerHTML='<div class="empty-state"><p>No messages yet</p></div>'; return; }
        container.innerHTML = msgs.map(m=>{ const _ts = m.created_at||m.timestamp||0; const _d = new Date(_ts > 0 && _ts < 1e12 ? _ts*1000 : _ts); return `<div class="thread-msg"><div class="thread-msg-author">${window.escapeHtml(m.author_username||m.author_name||'Unknown')}</div><div class="thread-msg-content">${window.escapeHtml(m.content||'')}</div><div class="thread-msg-time">${_d.toLocaleString()}</div></div>`; }).join('');
        container.scrollTop = container.scrollHeight;
    } catch(e){ container.innerHTML = `<div class="empty-state"><p>Failed to load: ${window.escapeHtml(e.message)}</p></div>`; }
}

// context menu hook: add "Create thread" for messages
export function getThreadContextMenuItems(message) {
    if (!AppState.currentChannel) return [];
    return [
        { label: 'Create thread from message', icon: 'chat-teardrop-text', action:'create_thread', handler: ()=> showCreateThreadModal(message.id) },
        { label: 'View threads', icon: 'list', action:'view_threads', handler: ()=> showThreadsPane() },
    ];
}
