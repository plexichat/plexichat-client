/**
 * Plexichat UI Utilities - Emoji and Sticker pickers
 */

import { renderMenuLoading } from './loading.js';
import { getAuthenticatedMediaUrl } from './media.js';
import { escapeAttribute, escapeHtml, sanitizeUrl } from './sanitize.js';

// Emoji/sticker names, ids and URLs are server-controlled. Escape and URL-gate
// them with the statically imported helpers, never through the mutable
// `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl` bridges:
// those can be replaced (DOM clobbering or another script) with identity
// functions, which turned each of the innerHTML templates below into a
// stored-XSS sink.

export const EmojiPicker = {
    element: null,
    callback: null,
    serverEmojis: [],
    currentServerId: null,
    currentCategory: 'Smileys',
    loadingServerEmojis: false,
    unicodeEmojis: {
        'Smileys': ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😙', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕', '😟', '🙁', '😮', '😯', '😲', '😳', '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖'],
        'Gestures': ['👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦵', '🦶', '👂', '🦻', '👃', '🧠', '🦷', '🦴', '👀', '👁️', '👅', '👄'],
        'People': ['👶', '👧', '🧒', '👦', '👩', '🧑', '👨', '👩‍🦱', '🧑‍🦱', '👨‍🦱', '👩‍🦰', '🧑‍🦰', '👨‍🦰', '👱‍♀️', '👱', '👱‍♂️', '👩‍🦳', '🧑‍🦲', '👨‍🦳', '👵', '🧓', '👴', '👲', '👳‍♀️', '👳', '👳‍♂️', '🧕', '👮‍♀️', '👮', '👮‍♂️', '👷‍♀️', '👷', '👷‍♂️', '💂‍♀️', '💂', '💂‍♂️', '🕵️‍♀️', '🕵️', '🕵️‍♂️', '👩‍⚕️', '🧑‍⚕️', '👨‍⚕️', '👩‍🌾', '🧑‍🌾', '👨‍🌾', '👩‍🍳', '🧑‍🍳', '👨‍🍳', '👩‍🎓', '🧑‍🎓', '👨‍🎓', '👩‍🎤', '🧑‍🎤', '👨‍🎤', '👩‍🏫', '🧑‍🏫', '👨‍🏫', '👩‍🏭', '🧑‍🏭', '👨‍🏭', '👩‍💻', '🧑‍💻', '👨‍💻', '👩‍💼', '🧑‍💼', '👨‍💼', '👩‍🔧', '🧑‍🔧', '👨‍🔧', '👩‍🔬', '🧑‍🔬', '👨‍🔬', '👩‍🎨', '🧑‍🎨', '👨‍🎨', '👩‍🚒', '🧑‍🚒', '👨‍🚒', '👩‍✈️', '🧑‍✈️', '👨‍✈️', '👩‍🚀', '🧑‍🚀', '👨‍🚀', '👩‍⚖️', '🧑‍⚖️', '👨‍⚖️', '👰', '🤵', '👸', '🤴', '🥷', '🦸‍♀️', '🦸', '🦸‍♂️', '🦹‍♀️', '🦹', '🦹‍♂️', '🤶', '🎅', '🧙‍♀️', '🧙', '🧙‍♂️', '🧝‍♀️', '🧝', '🧝‍♂️', '🧛‍♀️', '🧛', '🧛‍♂️', '🧟‍♀️', '🧟', '🧟‍♂️', '🧞‍♀️', '🧞', '🧞‍♂️', '🧜‍♀️', '🧜', '🧜‍♂️', '🧚‍♀️', '🧚', '🧚‍♂️', '👼', '🤰', '🤱', '👩‍🍼', '🧑‍🍼', '👨‍🍼'],
        'Nature': ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐽', '🐸', '🐵', '🙈', '🙉', '🙊', '🐒', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪱', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🪲', '🪳', '🕷️', '🕸️', '🦂', '🐢', '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🐆', '🦓', '🦍', '🦧', '🐘', '🦛', '🦏', '🐪', '🐫', '🦒', '🦘', '🦬', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🦙', '🐐', '🦌', '🐕', '🐩', '🦮', '🐕‍🦺', '🐈', '🐈‍⬛', '🐓', '🦃', '🦚', '🦜', '🦢', '🦩', '🕊️', '🐇', '🦝', '🦨', '🦡', '🦫', '🦦', '🦥', '🐁', '🐀', '🐿️', '🦔', '🐾', '🐉', '🐲', '🌵', '🎄', '🌲', '🌳', '🌴', '🌱', '🌿', '☘️', '🍀', '🎍', '🪴', '🎋', '🍃', '🍂', '🍁', '🍄', '🐚', '🪨', '🌾', '💐', '🌷', '🌹', '🥀', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝', '🌛', '🌜', '🌚', '🌕', '🌖', '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌙', '🌎', '🌍', '🌏', '🪐', '💫', '⭐', '🌟', '✨', '⚡', '☄️', '💥', '🔥', '🌪️', '🌈', '☀️', '🌤️', '⛅', '🌥️', '☁️', '🌦️', '🌧️', '⛈️', '🌩️', '🌨️', '❄️', '☃️', '⛄', '🌬️', '💨', '💧', '💦', '☔', '☂️', '🌊', '🌫️'],
        'Food': ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🫑', '🌽', '🥕', '🫒', '🧄', '🧅', '🍄', '🥜', '🫘', '🌰', '🍞', '🥐', '🥖', '🫓', '🥨', '🥯', '🥞', '🧇', '🧀', '🍖', '🍗', '🥩', '🥓', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🫔', '🥙', '🧆', '🥚', '🍳', '🥘', '🍲', '🫕', '🥣', '🥗', '🍿', '🧈', '🧂', '🥫', '🍱', '🍘', '🍙', '🍚', '🍛', '🍜', '🍝', '🍠', '🍢', '🍣', '🍤', '🍥', '🥮', '🍡', '🥟', '🥠', '🥡', '🦀', '🦞', '🦐', '🦑', '🍦', '🍧', '🍨', '🍩', '🍪', '🎂', '🍰', '🧁', '🥧', '🍫', '🍬', '🍭', '🍮', '🍯', '🍼', '🥛', '☕', '🫖', '🍵', '🍶', '🍾', '🍷', '🍸', '🍹', '🍺', '🍻', '🥂', '🥃', '🥤', '🧋', '🧃', '🧉', '🧊', '🥢', '🍽️', '🍴', '🥄', '🫙'],
        'Activities': ['🎃', '🎄', '🎆', '🎇', '🧨', '✨', '🎈', '🎉', '🎊', '🎋', '🎍', '🎎', '🎏', '🎐', '🎑', '🧧', '🎀', '🎁', '🎗️', '🎟️', '🎫', '🎖️', '🏆', '🏅', '🥇', '🥈', '🥉', '⚽', '⚾', '🥎', '🏀', '🏐', '🏈', '🏉', '🎾', '🏸', '🏒', '🏑', '🏏', '🥍', '🏹', '🎣', '🤿', '🥊', '🥋', '⛸️', '🎿', '🛷', '🥌', '🎯', '🪀', '🪁', '🎮', '🕹️', '🎰', '🎲', '🧩', '🧸', '🪅', '🪩', '🪆', '🎨', '🖼️', '🧵', '🪡', '🧶', '🎹', '🥁', '🪘', '🎷', '🎺', '🎸', '🪕', '🎻', '🪗', '🎬', '🎤', '🎧', '📻', '♟️', '🎳'],
        'Travel': ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🛵', '🏍️', '🛺', '🚲', '🛴', '🛹', '🛼', '⛽', '🚨', '🚥', '🚦', '🛑', '🚧', '⚓', '⛵', '🚤', '🛳️', '⛴️', '🚢', '✈️', '🛩️', '🛫', '🛬', '🪂', '💺', '🚁', '🚟', '🚠', '🚡', '🚀', '🛸', '🛰️', '🌠', '🌌', '🗺️', '🗿', '🗽', '🗼', '🏰', '🏯', '🏟️', '🎡', '🎢', '🎠', '⛲', '🏖️', '🏝️', '🏜️', '🌋', '⛰️', '🏔️', '🛤️', '🛣️', '🗾', '🎑', '🏞️', '🌅', '🌄', '🌠', '🎇', '🎆', '🌇', '🌆', '🌃', '🌌', '🌉', '🌁'],
        'Objects': ['⌚', '📱', '📲', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '🖲️', '🕹️', '🗜️', '💽', '💾', '💿', '📀', '📼', '📷', '📸', '📹', '🎥', '📽️', '🎞️', '📞', '☎️', '📟', '📠', '📺', '📻', '🎙️', '🎚️', '🎛️', '🧭', '⏱️', '⏲️', '⏰', '🕰️', '⌛', '⏳', '📡', '🔋', '🔌', '💡', '🔦', '🕯️', '🪔', '🧯', '🛢️', '💸', '💵', '💴', '💶', '💷', '🪙', '💰', '💳', '💎', '⚖️', '🪜', '🧰', '🪛', '🔧', '🔨', '⚒️', '🛠️', '⛏️', '🪚', '🔩', '⚙️', '🪝', '🧱', '⛓️', '🧲', '🔫', '💣', '🪓', '🔪', '🗡️', '⚔️', '🛡️', '⚰️', '🪦', '⚱️', '🏺', '🔮', '📿', '🧿', '💈', '⚗️', '🔭', '🔬', '🕳️', '🩹', '🩺', '💊', '💉', '🩸', '🧬', '🦠', '🧫', '🧪', '🌡️', '🧹', '🪠', '🧺', '🧻', '🚽', '🚰', '🚿', '🛁', '🛀', '🧼', '🪥', '🪒', '🧽', '🪣', '🧴', '🛎️', '🔑', '🗝️', '🚪', '🪑', '🛋️', '🛏️', '🛌', '🖼️', '🪞', '🪟', '🛍️', '🛒', '✉️', '📩', '📨', '📧', '💌', '📥', '📤', '📦', '🏷️', '🪧', '📪', '📫', '📬', '📭', '📮', '📯', '📜', '📃', '📄', '📑', '📊', '📈', '📉', '🗒️', '🗓️', '📆', '📅', '🗑️', '📇', '🗃️', '🗳️', '🗄️', '📋', '📁', '📂', '🗂️', '🗞️', '📰', '📓', '📔', '📒', '📕', '📗', '📘', '📙', '📚', '📖', '🔖', '🧷', '🔗', '📎', '🖇️', '📐', '📏', '🧮', '📌', '📍', '🚩', '🎌', '🏳️', '🏴', '🏴‍☠️', '🔐', '🔒', '🔓', '🔏', '🖊️', '🖋️', '✒️', '📝', '✏️', '🖍️', '🖌️', '🔍', '🔎'],
        'Symbols': ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎', '☯️', '☦️', '🛐', '⛎', '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺', '🈷️', '✴️', '🆚', '💮', '🉐', '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲', '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌', '⭕', '📛', '🚫', '💯', '💢', '♨️', '🚷', '🚯', '🚳', '🚱', '🔞', '📵', '🚭', '❗', '❕', '❓', '❔', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️', '🚸', '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ', '🌀', '💤', '🏧', '🚾', '♿', '🅿️', '🛗', '🈳', '🈂️', '🛂', '🛃', '🛄', '🛅', '🚹', '🚺', '🚼', '⚧️', '🚻', '🚮', '🎦', '📶', '🈁', '🔣', 'ℹ️', '🔤', '🔡', '🔠', '🆖', '🆗', '🆙', '🆒', '🆕', '🆓', '0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟', '🔢', '#️⃣', '*️⃣', '⏏️', '▶️', '⏸️', '⏯️', '⏹️', '⏺️', '⏭️', '⏮️', '⏩', '⏪', '⏫', '⏬', '◀️', '🔼', '🔽', '➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '↙️', '↖️', '↕️', '↔️', '↪️', '↩️', '⤴️', '⤵️', '🔀', '🔁', '🔂', '🔄', '🔃', '🎵', '🎶', '➕', '➖', '➗', '✖️', '♾️', '💲', '💱', '™️', '©️', '®️', '🔚', '🔙', '🔛', '🔝', '🔜', '〰️', '➰', '➿', '✔️', '☑️', '🔘', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '🔺', '🔻', '🔸', '🔹', '🔶', '🔷', '🔳', '🔲', '▪️', '▫️', '◾️', '◽️', '◼️', '◻️', '🟫', '🟪', '🟥', '🟧', '🟨', '🟩', '🟦']
    },

    init() {
        this.element = document.getElementById('emoji-picker');
        if (!this.element) return;

        // Ensure proper HTML structure
        this.element.innerHTML = `
            <div class="emoji-picker-header">
                <div class="emoji-picker-tabs" id="emoji-category-tabs"></div>
            </div>
            <div id="emoji-grid" class="emoji-grid"></div>
        `;

        this._renderTabs();
        this._renderPicker();
        this._setupEventListeners();
    },

    _renderTabs() {
        const tabsContainer = document.getElementById('emoji-category-tabs');
        if (!tabsContainer) return;

        const categories = [];
        if (this.serverEmojis.length > 0) categories.push('Server');
        categories.push(...Object.keys(this.unicodeEmojis));

        const html = categories.map(cat =>
            `<div class="emoji-tab${this.currentCategory === cat ? ' active' : ''}" data-category="${escapeAttribute(cat)}">${this._getCategoryIcon(cat)}</div>`
        ).join('');

        tabsContainer.innerHTML = html;
    },

    _getCategoryIcon(cat) {
        switch (cat) {
            case 'Server': return '<i class="ph ph-house"></i>';
            case 'Smileys': return '<i class="ph ph-smiley"></i>';
            case 'Gestures': return '<i class="ph ph-thumbs-up"></i>';
            case 'People': return '<i class="ph ph-user"></i>';
            case 'Nature': return '<i class="ph ph-tree"></i>';
            case 'Food': return '<i class="ph ph-hamburger"></i>';
            case 'Activities': return '<i class="ph ph-soccer-ball"></i>';
            case 'Travel': return '<i class="ph ph-car"></i>';
            case 'Objects': return '<i class="ph ph-lightbulb"></i>';
            case 'Symbols': return '<i class="ph ph-heart"></i>';
            default: return '<i class="ph ph-question"></i>';
        }
    },

    _renderPicker() {
        const grid = document.getElementById('emoji-grid');
        if (!grid) return;

        let html = '';

        if (this.currentCategory === 'Server') {
            html += '<div class="emoji-category"><div class="emoji-category-title">Server Emojis</div><div class="emoji-category-grid">';
            if (this.loadingServerEmojis) {
                html += renderMenuLoading('Loading server emoji...');
            } else if (this.serverEmojis.length === 0) {
                html += '<div class="emoji-empty">No server emojis available</div>';
            } else {
                html += this.serverEmojis.map(e =>
                    `<div class="emoji-item custom-emoji" data-emoji="${escapeAttribute(`<:${e.name}:${e.id}>`)}" data-custom="true" title=":${escapeAttribute(e.name)}:">
                        <img src="${sanitizeUrl(getAuthenticatedMediaUrl(e.url))}" alt=":${escapeAttribute(e.name)}:" loading="lazy">
                    </div>`
                ).join('');
            }
            html += '</div></div>';
        } else {
            const emojis = this.unicodeEmojis[this.currentCategory] || [];
            html += `<div class="emoji-category"><div class="emoji-category-title">${this.currentCategory}</div><div class="emoji-category-grid">`;
            html += emojis.map(e =>
                `<div class="emoji-item" data-emoji="${escapeAttribute(e)}">${escapeHtml(e)}</div>`
            ).join('');
            html += '</div></div>';
        }

        grid.innerHTML = html;
    },

    _setupEventListeners() {
        this.element.addEventListener('click', (e) => {
            // Stop propagation to prevent document-level hide handler from firing
            e.stopPropagation();

            // Handle tab clicks
            const tab = e.target.closest('.emoji-tab');
            if (tab) {
                this.currentCategory = tab.dataset.category;
                this._renderTabs();
                this._renderPicker();
                return;
            }

            // Handle emoji clicks
            const item = e.target.closest('.emoji-item');
            if (item && this.callback) {
                this.callback(item.dataset.emoji);
                this.hide();
            }
        });

        document.addEventListener('click', (e) => {
            if (this.element && !this.element.classList.contains('hidden')) {
                if (!e.target.closest('.emoji-picker') && !e.target.closest('.emoji-btn') && !e.target.closest('#status-emoji-btn')) {
                    this.hide();
                }
            }
        }, true); // Use capture phase to catch clicks before they trigger other things
    },

    async loadServerEmojis(serverId) {
        if (!serverId) {
            this.serverEmojis = [];
            this._renderTabs();
            this._renderPicker();
            return;
        }

        if (this.currentServerId === serverId && this.serverEmojis.length > 0) {
            return;
        }

        this.currentServerId = serverId;
        this.loadingServerEmojis = true;
        this.currentCategory = 'Server';
        this._renderTabs();
        this._renderPicker();

        if (typeof PlexiAPI === 'undefined') {
            this.serverEmojis = [];
            this.loadingServerEmojis = false;
            this._renderTabs();
            this._renderPicker();
            return;
        }

        try {
            const result = await PlexiAPI.getServerEmojis(serverId);
            if (result && !result.error && Array.isArray(result)) {
                this.serverEmojis = result.filter(e => e.available && e.url);
                if (this.serverEmojis.length > 0 && this.currentCategory === 'Smileys') {
                    this.currentCategory = 'Server';
                }
            } else {
                this.serverEmojis = [];
            }
        } catch (err) {
            console.warn('Failed to load server emojis:', err);
            this.serverEmojis = [];
        }

        this.loadingServerEmojis = false;
        this._renderTabs();
        this._renderPicker();
    },

    updateServerEmojis(serverId, emojis = []) {
        const normalized = Array.isArray(emojis)
            ? emojis.filter(e => e?.available && e?.url)
            : [];

        if (serverId && typeof PlexiAPI !== 'undefined') {
            PlexiAPI.warmCache?.(`/servers/${serverId}/emojis`, normalized);
        }

        if (String(this.currentServerId) !== String(serverId)) {
            return;
        }

        this.serverEmojis = normalized;
        if (this.currentCategory === 'Server' && normalized.length === 0) {
            this.currentCategory = 'Smileys';
        } else if (normalized.length > 0 && this.currentCategory === 'Smileys') {
            this.currentCategory = 'Server';
        }

        this._renderTabs();
        this._renderPicker();
    },

    show(x, y, callback, serverId = null) {
        if (!this.element) {
            this.init();
        }
        if (!this.element) return;

        this.callback = callback;

        // Load server emojis if server changed
        if (serverId) {
            this.loadServerEmojis(serverId);
        } else {
            this.serverEmojis = [];
            if (this.currentCategory === 'Server') this.currentCategory = 'Smileys';
            this._renderTabs();
            this._renderPicker();
        }

        // Use requestAnimationFrame to ensure rendering is complete before measuring
        requestAnimationFrame(() => {
            const pickerWidth = 320;
            const pickerHeight = 350;

            let left = x;
            let top = y - pickerHeight - 10; // Default: above the button

            // If off-screen top, show below the button instead
            if (top < 10) {
                top = y + 20; // 20px offset for the button itself
            }

            // If off-screen right, shift left
            if (left + pickerWidth > window.innerWidth - 10) {
                left = window.innerWidth - pickerWidth - 10;
            }

            // If off-screen bottom (after shift), shift up
            if (top + pickerHeight > window.innerHeight - 10) {
                top = window.innerHeight - pickerHeight - 10;
            }

            // Ensure we don't go off the top/left edge at all
            left = Math.max(10, left);
            top = Math.max(10, top);

            this.element.style.left = `${left}px`;
            this.element.style.top = `${top}px`;
            this.element.classList.remove('hidden');
        });
    },

    hide() {
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
    },

    clearCache(serverId = null) {
        if (serverId && String(this.currentServerId) !== String(serverId)) {
            return;
        }
        this.serverEmojis = [];
        this.currentServerId = null;
        if (this.currentCategory === 'Server') {
            this.currentCategory = 'Smileys';
        }
    }
};

export const StickerPicker = {
    element: null,
    callback: null,
    serverPacks: [],
    currentServerId: null,
    currentPackId: null,
    loadingServerStickers: false,

    init() {
        this.element = document.getElementById('sticker-picker');
        if (!this.element) {
             const container = document.createElement('div');
             container.id = 'sticker-picker';
             container.className = 'emoji-picker hidden';
             document.body.appendChild(container);
             this.element = container;
        }

        this.element.innerHTML = `
            <div class="emoji-picker-header">
                <div class="emoji-picker-tabs" id="sticker-pack-tabs"></div>
            </div>
            <div id="sticker-grid" class="emoji-grid"></div>
        `;

        this._setupEventListeners();
    },

    async loadServerStickers(serverId) {
        if (!serverId) {
            this.serverPacks = [];
            this._render();
            return;
        }

        if (this.currentServerId === serverId && this.serverPacks.length > 0) {
            return;
        }

        this.currentServerId = serverId;
        this.loadingServerStickers = true;
        this._render();

        if (typeof PlexiAPI === 'undefined') {
            this.serverPacks = [];
            this.loadingServerStickers = false;
            this._render();
            return;
        }

        try {
            const result = await PlexiAPI.getServerStickers(serverId);
            if (result && !result.error && Array.isArray(result)) {
                this.serverPacks = result;
                if (this.serverPacks.length > 0) {
                    this.currentPackId = this.serverPacks[0].id;
                }
            } else {
                this.serverPacks = [];
            }
        } catch (err) {
            console.warn('Failed to load server stickers:', err);
            this.serverPacks = [];
        }

        this.loadingServerStickers = false;
        this._render();
    },

    _render() {
        this._renderTabs();
        this._renderPicker();
    },

    _renderTabs() {
        const tabsContainer = document.getElementById('sticker-pack-tabs');
        if (!tabsContainer) return;

        if (this.loadingServerStickers) {
            tabsContainer.innerHTML = '<div class="emoji-tab active">...</div>';
            return;
        }

        if (this.serverPacks.length === 0) {
            tabsContainer.innerHTML = '<div class="emoji-tab active"><i class="ph ph-prohibit"></i></div>';
            return;
        }

        const html = this.serverPacks.map(pack =>
            `<div class="emoji-tab${this.currentPackId === pack.id ? ' active' : ''}" data-pack-id="${escapeAttribute(pack.id)}" title="${escapeAttribute(pack.name)}"><i class="ph ph-package"></i></div>`
        ).join('');

        tabsContainer.innerHTML = html;
    },

    _renderPicker() {
        const grid = document.getElementById('sticker-grid');
        if (!grid) return;

        if (this.loadingServerStickers) {
            grid.innerHTML = renderMenuLoading('Loading stickers...');
            return;
        }

        if (this.serverPacks.length === 0) {
            grid.innerHTML = '<div class="emoji-empty">No stickers available</div>';
            return;
        }

        const currentPack = this.serverPacks.find(p => p.id === this.currentPackId) || this.serverPacks[0];

        let html = `<div class="emoji-category"><div class="emoji-category-title">${escapeHtml(currentPack.name)}</div><div class="emoji-category-grid sticker-grid-layout">`;

        if (currentPack.stickers.length === 0) {
             html += '<div class="emoji-empty">Pack is empty</div>';
        } else {
            html += currentPack.stickers.map(s =>
                `<div class="sticker-item" data-sticker-id="${escapeAttribute(s.id)}" title="${escapeAttribute(s.name)}" style="width: 80px; height: 80px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 5px;">
                    <img src="${sanitizeUrl(getAuthenticatedMediaUrl(s.url))}" alt="${escapeAttribute(s.name)}" loading="lazy" style="max-width: 100%; max-height: 100%; object-fit: contain;">
                </div>`
            ).join('');
        }

        html += '</div></div>';
        grid.innerHTML = html;
    },

    _setupEventListeners() {
        this.element.addEventListener('click', (e) => {
            e.stopPropagation();

            const tab = e.target.closest('.emoji-tab');
            if (tab && tab.dataset.packId) {
                this.currentPackId = tab.dataset.packId;
                this._render();
                return;
            }

            const item = e.target.closest('.sticker-item');
            if (item && this.callback) {
                const stickerId = item.dataset.stickerId;
                // Contract: consumers receive the full sticker object
                // (id/name/url), not the raw id string.
                let sticker = null;
                for (const pack of this.serverPacks) {
                    const match = (pack.stickers || []).find(
                        s => String(s.id) === String(stickerId)
                    );
                    if (match) {
                        sticker = match;
                        break;
                    }
                }
                if (sticker) {
                    this.callback(sticker);
                    this.hide();
                }
            }
        });

        document.addEventListener('click', (e) => {
            if (this.element && !this.element.classList.contains('hidden')) {
                if (!e.target.closest('.emoji-picker') && !e.target.closest('.sticker-btn')) {
                    this.hide();
                }
            }
        }, true);
    },

    show(x, y, callback, serverId = null) {
        if (!this.element) {
            this.init();
        }
        if (!this.element) return;

        this.callback = callback;

        if (serverId) {
            this.loadServerStickers(serverId);
        } else {
            this.serverPacks = [];
            this._render();
        }

        requestAnimationFrame(() => {
            const pickerWidth = 320;
            const pickerHeight = 350;
            let left = x;
            let top = y - pickerHeight - 10;

            if (top < 10) top = y + 20;
            if (left + pickerWidth > window.innerWidth - 10) left = window.innerWidth - pickerWidth - 10;
            if (top + pickerHeight > window.innerHeight - 10) top = window.innerHeight - pickerHeight - 10;

            left = Math.max(10, left);
            top = Math.max(10, top);

            this.element.style.left = `${left}px`;
            this.element.style.top = `${top}px`;
            this.element.classList.remove('hidden');
        });
    },

    hide() {
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
    }
};
