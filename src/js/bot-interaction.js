/**
 * Plexichat Bot Interaction Handler
 * Handles bot interactions: buttons, selects, modals
 */

var BotInteractionHandler = window.BotInteractionHandler || {
    activeModals: {},

    handleInteraction(data) {
        if (!data || !data.type) return;
        switch (data.type) {
            case 'MESSAGE_COMPONENT':
                this.handleComponentInteraction(data);
                break;
            case 'MODAL_SUBMIT':
                this.handleModalSubmit(data);
                break;
            case 'APPLICATION_COMMAND':
                this.handleCommand(data);
                break;
            case 'AUTOCOMPLETE':
                this.handleAutocomplete(data);
                break;
            case 'PING':
                this.respondToInteraction(data.id, data.token, { type: 1 });
                break;
        }
    },

    handleResponse(data) {
        if (data && data.message_id && data.channel_id && typeof loadMessages === 'function') {
            loadMessages(data.channel_id);
        }
    },

    handleComponentInteraction(data) {
        var customId = data.custom_id || '';
        var channelId = data.channel_id || (data.message ? data.message.channel_id : null);

        // Show loading on clicked button
        var btn = document.querySelector('[data-custom-id="' + String(customId).replace(/"/g, '&quot;') + '"]');
        if (btn) { btn.disabled = true; btn.dataset.originalText = btn.textContent; btn.innerHTML = renderSpinner('xs') + ' ' + btn.textContent; }

        // Respond with deferred update
        if (channelId && data.interaction_token) {
            PlexiAPI.respondToInteraction(data.interaction_token, { type: 5, data: {} }).catch(function() {});
        }

        // Reload messages
        if (channelId && typeof loadMessages === 'function') {
            setTimeout(function() { loadMessages(channelId); }, 500);
        }
    },

    handleModalSubmit(data) {
        var modal = document.getElementById('bot-modal-' + (data.custom_id || ''));
        if (modal) modal.remove();
        if (data.channel_id && typeof loadMessages === 'function') loadMessages(data.channel_id);
    },

    handleCommand(data) {
        if (data.channel_id && typeof loadMessages === 'function') loadMessages(data.channel_id);
    },

    handleAutocomplete() {},

    respondToInteraction(token, response) {
        return PlexiAPI.respondToInteraction(token, response);
    },

    renderComponents(components) {
        if (!components || components.length === 0) return '';
        var html = '<div class="interaction-components">';
        for (var i = 0; i < components.length; i++) {
            html += this.renderActionRow(components[i]);
        }
        html += '</div>';
        return html;
    },

    renderActionRow(row) {
        if (!row || !row.components) return '';
        var html = '<div class="action-row">';
        for (var i = 0; i < row.components.length; i++) {
            html += this.renderComponent(row.components[i]);
        }
        html += '</div>';
        return html;
    },

    renderComponent(comp) {
        switch (comp.type) {
            case 1: return this.renderActionRow(comp);
            case 2: return this.renderButton(comp);
            case 3: return this.renderSelectMenu(comp);
            default: return '';
        }
    },

    renderButton(btn) {
        var label = typeof escapeHtml === 'function' ? escapeHtml(btn.label || '') : (btn.label || '');
        var cid = typeof escapeAttribute === 'function' ? escapeAttribute(btn.custom_id || '') : (btn.custom_id || '');
        var disabled = btn.disabled ? ' disabled' : '';
        var s = btn.style || 1;
        var emojiHtml = '';
        if (btn.emoji) {
            if (btn.emoji.id) emojiHtml = '<img class="interaction-emoji" src="/api/v1/emojis/' + btn.emoji.id + '.png" alt="" /> ';
            else if (btn.emoji.name) emojiHtml = '<span class="interaction-emoji">' + (typeof escapeHtml === 'function' ? escapeHtml(btn.emoji.name) : btn.emoji.name) + '</span> ';
        }
        return '<button class="interaction-button style-' + s + '" data-custom-id="' + cid + '" type="button"' + disabled + '>' + emojiHtml + label + '</button>';
    },

    renderSelectMenu(sel) {
        var cid = typeof escapeAttribute === 'function' ? escapeAttribute(sel.custom_id || '') : (sel.custom_id || '');
        var ph = typeof escapeHtml === 'function' ? escapeHtml(sel.placeholder || 'Select...') : (sel.placeholder || 'Select...');
        var disabled = sel.disabled ? ' disabled' : '';
        var opts = sel.options || [];
        var html = '<select class="interaction-select" data-custom-id="' + cid + '"' + disabled + '><option value="">' + ph + '</option>';
        for (var i = 0; i < opts.length; i++) {
            var v = typeof escapeAttribute === 'function' ? escapeAttribute(opts[i].value || '') : (opts[i].value || '');
            var l = typeof escapeHtml === 'function' ? escapeHtml(opts[i].label || opts[i].value || '') : (opts[i].label || opts[i].value || '');
            var d = opts[i].default ? ' selected' : '';
            html += '<option value="' + v + '"' + d + '>' + l + '</option>';
        }
        html += '</select>';
        return html;
    }
};

window.BotInteractionHandler = BotInteractionHandler;
