
import { escapeHtml } from '../ui/sanitize.js';

// Server-controlled author names, message bodies and channel/recipient names
// land in the innerHTML templates below. Use the statically imported escaper,
// never the mutable `window.escapeHtml` bridge: a clobbered bridge (DOM
// clobbering or another page script) can be an identity function, which turns
// every one of those templates into a stored-XSS sink.

export async function showForwardModal(message) {
    let modal = document.getElementById('forward-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'forward-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content" role="dialog" aria-modal="true">
                <div class="modal-header">
                    <h2><i class="ph ph-arrow-bend-up-right"></i> Forward Message</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="feature-forward-preview" id="forward-preview"></div>
                    <div class="form-group">
                        <label>Select Target Conversation</label>
                        <select id="forward-target" class="form-input" aria-label="Forward to">
                            <option value="">Loading channels...</option>
                        </select>
                    </div>
                    <div id="forward-error" class="error-message"></div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close aria-label="Close">Cancel</button>
                    <button class="btn btn-primary" id="confirm-forward-btn">Forward</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
    }

    const preview = modal.querySelector('#forward-preview');
    preview.innerHTML = `
        <div class="feature-forward-msg">
            <strong>${escapeHtml(message.author_username || 'Unknown')}</strong>
            <p>${escapeHtml((message.content || '').substring(0, 200))}</p>
        </div>
    `;

    const select = modal.querySelector('#forward-target');
    // Collect every option first and parse the <select> once; appending with
    // innerHTML += re-parsed the growing list on every channel.
    const options = ['<option value="">Select a channel...</option>'];

    try {
        const dmResult = await PlexiAPI.getDMChannels();
        if (!dmResult.error && Array.isArray(dmResult)) {
            dmResult.forEach(ch => {
                const name = ch.name || ch.recipient?.username || 'DM';
                options.push(`<option value="${escapeHtml(String(ch.id))}">${escapeHtml(name)}</option>`);
            });
        }
    } catch {}

    Object.entries(AppState.channels).forEach(([serverId, channels]) => {
        if (Array.isArray(channels) && channels.length > 0) {
            const server = AppState.servers.find(s => String(s.id) === String(serverId));
            const serverName = server?.name || 'Server';
            channels.filter(c => c.channel_type === 'text').forEach(ch => {
                options.push(`<option value="${escapeHtml(String(ch.id))}"># ${escapeHtml(serverName)} / ${escapeHtml(ch.name)}</option>`);
            });
        }
    });

    select.innerHTML = options.join('');

    modal.querySelector('#confirm-forward-btn').onclick = async () => {
        const targetId = select.value;
        if (!targetId) { window.showToast('Select a target', 'error'); return; }

        const result = await PlexiAPI.forwardMessage(message.id, targetId);
        if (result.error) {
            modal.querySelector('#forward-error').textContent = result.error.message;
        } else {
            window.showToast('Message forwarded!', 'success');
            modal.classList.add('hidden');
        }
    };

    modal.classList.remove('hidden');
}