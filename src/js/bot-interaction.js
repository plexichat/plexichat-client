/**
 * Plexichat Bot Interaction Handler
 * Handles bot interactions: buttons, selects, modals
 */

import { escapeAttribute, escapeHtml } from './ui/sanitize.js';

// JSON.parse keeps `__proto__` / `constructor` / `prototype` as ordinary own
// keys. Copying those with `Object.assign({}, data)` or `out[key] = ...` into a
// fresh `{}` invokes the inherited setter for `__proto__` and reparents the
// target to an attacker-chosen object. The interaction envelope arrives from
// the gateway (websocket-dispatch.js), so a malicious/compromised server could
// forge fields the handlers read (custom_id, channel_id, interaction_token,
// ...) through the prototype without ever declaring them on the frame. Drop
// the dangerous keys at every copy boundary, matching snowflakes.js and the
// websocket receive boundary.
var UNSAFE_COPY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

var BotInteractionHandler = window.BotInteractionHandler || {
    activeModals: {},

    handleInteraction(data) {
        if (!data || data.type == null) return;

        // The gateway sends numeric InteractionType values and the bearer
        // token under `token`; normalize the wire payload once so all client
        // handlers use the same names and types.
        var typeNames = {
            1: 'PING',
            2: 'APPLICATION_COMMAND',
            3: 'MESSAGE_COMPONENT',
            4: 'AUTOCOMPLETE',
            5: 'MODAL_SUBMIT'
        };
        // Copy the envelope through a filtered helper first: a raw
        // `Object.assign({}, data, ...)` would honour an own `__proto__` key on
        // `data` and reparent `normalized` before the explicit fields are even
        // applied.
        var safeData = {};
        Object.keys(data).forEach(function(key) {
            if (!UNSAFE_COPY_KEYS.has(key)) safeData[key] = data[key];
        });
        var normalized = Object.assign(safeData, {
            type: typeNames[data.type] || data.type,
            interaction_token: data.interaction_token || data.token,
            server_id: data.server_id || data.guild_id,
            user_id: data.user_id || (data.user && data.user.id),
            message_id: data.message_id || (data.message && data.message.id)
        });
        if (normalized.data && typeof normalized.data === 'object' && !Array.isArray(normalized.data)) {
            Object.keys(normalized.data).forEach(function(key) {
                // `data.type` is a command/component field, not the
                // interaction envelope type. The prototype-polluting keys are
                // dropped here too so a crafted component payload cannot give
                // `normalized` an inherited `custom_id` / `channel_id` / etc.
                if (key !== 'type' && !UNSAFE_COPY_KEYS.has(key)) {
                    normalized[key] = normalized.data[key];
                }
            });
        }

        switch (normalized.type) {
            case 'MESSAGE_COMPONENT':
                this.handleComponentInteraction(normalized);
                break;
            case 'MODAL_SUBMIT':
                this.handleModalSubmit(normalized);
                break;
            case 'APPLICATION_COMMAND':
                this.handleCommand(normalized);
                break;
            case 'AUTOCOMPLETE':
                this.handleAutocomplete(normalized);
                break;
            case 'PING':
                this.respondToInteraction(normalized.interaction_token, {
                    application_id: normalized.application_id,
                    type: 1
                }).catch(function() {});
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
        if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.dataset.originalText = btn.textContent; btn.innerHTML = window.renderSpinner('xs') + ' ' + btn.textContent; }

        // Respond with deferred update
        if (channelId && data.interaction_token) {
            PlexiAPI.respondToInteraction(data.interaction_token || data.token, {
                application_id: data.application_id,
                type: 5,
                data: {}
            }).catch(function() {});
        }

        // Reload messages
        if (channelId && typeof loadMessages === 'function') {
            setTimeout(function() {
                loadMessages(channelId);
                if (btn) btn.removeAttribute('aria-busy');
            }, 500);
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
        // Use the statically imported escapers. The previous guards tested
        // bare globals (`typeof escapeHtml === "function"`) but then called
        // the `window` bridges, so wherever those bridges were absent the
        // raw bot-controlled label/custom_id fell through unescaped into
        // the markup (stored XSS via a malicious/compromised bot or server).
        var label = escapeHtml(btn.label || '');
        var cid = escapeAttribute(btn.custom_id || '');
        var disabled = btn.disabled ? ' disabled' : '';

        // Button style is a closed numeric enum (1-5). It used to be
        // concatenated verbatim from the bot-controlled payload into the
        // class attribute, so `1" onmouseover="alert(1)` could break out and
        // inject an event handler (stored XSS). Coerce to an integer in range.
        var s = Number(btn.style);
        if (!Number.isInteger(s) || s < 1 || s > 5) s = 1;

        var emojiHtml = '';
        if (btn.emoji) {
            if (btn.emoji.id) {
                // Emoji ids are decimal snowflakes. Validate the shape before
                // interpolation and escape defensively: previously any string
                // (e.g. `1" onerror="alert(1)//`) landed in the img src and
                // could break out into an executable event handler.
                var emojiId = String(btn.emoji.id);
                if (/^\d{1,20}$/.test(emojiId)) {
                    var emojiAlt = btn.emoji.name ? ':' + String(btn.emoji.name) + ':' : 'Custom reaction emoji';
                    emojiHtml = '<img class="interaction-emoji" src="/api/v1/emojis/' + escapeAttribute(emojiId) + '.png" alt="' + escapeAttribute(emojiAlt) + '" /> ';
                }
            } else if (btn.emoji.name) {
                emojiHtml = '<span class="interaction-emoji">' + escapeHtml(btn.emoji.name) + '</span> ';
            }
        }
        return '<button class="interaction-button style-' + s + '" data-custom-id="' + cid + '" type="button"' + disabled + '>' + emojiHtml + label + '</button>';
    },

    renderSelectMenu(sel) {
        var cid = escapeAttribute(sel.custom_id || '');
        var ph = escapeHtml(sel.placeholder || 'Select...');
        var disabled = sel.disabled ? ' disabled' : '';
        var opts = sel.options || [];
        var html = '<select class="interaction-select" data-custom-id="' + cid + '" aria-label="' + escapeAttribute(sel.placeholder || 'Select an option') + '"' + disabled + '><option value="">' + ph + '</option>';
        for (var i = 0; i < opts.length; i++) {
            var v = escapeAttribute(opts[i].value || '');
            var l = escapeHtml(opts[i].label || opts[i].value || '');
            var d = opts[i].default ? ' selected' : '';
            html += '<option value="' + v + '"' + d + '>' + l + '</option>';
        }
        html += '</select>';
        return html;
    }
};

window.BotInteractionHandler = BotInteractionHandler;
