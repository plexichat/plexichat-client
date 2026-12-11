/**
 * Wire voice controls (mic, deafen, tools menu) in the user panel
 * @module features/voice/controls
 */
import { createVoiceSelfStateAnnouncer, VOICE_SELF_STATE_LIVE_REGION_ID } from '../../voice/self-state-announcer.js';
// The user-tools menu (#tools-btn -> #user-tools-menu) is a menu-button
// popover with the same open/close shape as the notifications dropdown, but
// it never registered with the shared history-dismiss guard: with the menu
// open, browser/Android Back replayed the channel entry underneath it
// instead of closing the menu. Opening arms the guard and every close path
// (trigger re-click, outside click, Tab, Escape, item activation) funnels
// through closeMenu, which unregisters through the same key.
import { registerHistoryDismiss, unregisterHistoryDismiss } from '../../ui/history-dismiss.js';

let _selfStateAnnouncer = null;
let _selfStateRegion = null;

function announceSelfState(muted, deafened) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    let region = document.getElementById(VOICE_SELF_STATE_LIVE_REGION_ID);
    if (!region && typeof document.createElement === 'function' && document.body
        && typeof document.body.appendChild === 'function') {
        region = document.createElement('span');
        region.id = VOICE_SELF_STATE_LIVE_REGION_ID;
        region.className = 'pcx-sr-only';
        document.body.appendChild(region);
    }
    if (!region) return;
    if (!_selfStateAnnouncer || _selfStateRegion !== region) {
        _selfStateAnnouncer = createVoiceSelfStateAnnouncer(region);
        _selfStateRegion = region;
    }
    _selfStateAnnouncer.noteState(muted, deafened);
}

function refreshVoiceUI() {
    const vm = window.VoiceManager;
    const micBtn = document.getElementById('mic-btn');
    const deafenBtn = document.getElementById('deafen-btn');

    if (micBtn && vm) {
        const muted = !!vm.isMuted;
        const pttMode = !!vm._pttMode;
        micBtn.classList.toggle('active', muted || pttMode);
        micBtn.setAttribute('aria-pressed', String(muted || pttMode));
        const icon = micBtn.querySelector('i');
        if (icon) icon.className = muted || pttMode ? 'ph ph-microphone-slash' : 'ph ph-microphone';
        const micName = pttMode ? 'Hold V to speak (PTT)' : (muted ? 'Unmute microphone' : 'Mute microphone');
        micBtn.title = micName;
        // aria-label wins over title for the accessible name. It is static in
        // app.html, so rewriting only title left a muted mic announcing
        // "Mute microphone" while the next click unmuted it. Refreshing it
        // here keeps the click, event and init paths in sync.
        micBtn.setAttribute('aria-label', micName);
    }
    if (deafenBtn && vm) {
        const deaf = !!vm.isDeafened;
        deafenBtn.classList.toggle('active', deaf);
        deafenBtn.setAttribute('aria-pressed', String(deaf));
        const icon = deafenBtn.querySelector('i');
        if (icon) icon.className = deaf ? 'ph ph-ear-slash' : 'ph ph-headphones';
        const deafenName = deaf ? 'Undeafen' : 'Deafen';
        deafenBtn.title = deafenName;
        deafenBtn.setAttribute('aria-label', deafenName);
    }
    if (vm) announceSelfState(!!vm.isMuted, !!vm.isDeafened);
}

export function wireVoiceControls() {
    const micBtn = document.getElementById('mic-btn');
    const deafenBtn = document.getElementById('deafen-btn');
    const toolsBtn = document.getElementById('tools-btn');
    const toolsMenu = document.getElementById('user-tools-menu');

    if (micBtn) {
        micBtn.addEventListener('click', () => {
            const vm = window.VoiceManager;
            if (vm && typeof vm.toggleMute === 'function') vm.toggleMute();
            refreshVoiceUI();
        });
    }
    if (deafenBtn) {
        deafenBtn.addEventListener('click', () => {
            const vm = window.VoiceManager;
            if (vm && typeof vm.toggleDeafen === 'function') vm.toggleDeafen();
            refreshVoiceUI();
        });
    }

    if (toolsBtn && toolsMenu) {
        // Query the live DOM on every interaction rather than caching rows:
        // the menu stays usable if the user panel is re-rendered on account
        // switch, and no per-account state is retained across switches.
        const menuItems = () => Array.from(
            toolsMenu.querySelectorAll('.user-tools-item[role="menuitem"]'),
        );

        const closeMenu = (restoreFocus = false) => {
            if (toolsMenu.classList.contains('hidden')) return;
            toolsMenu.classList.add('hidden');
            toolsBtn.setAttribute('aria-expanded', 'false');
            // Drop the Back guard on every UI close so its marker entry is
            // popped without replaying navigation; on a Back dismissal the
            // guard has already cleared the registry, so this is a no-op.
            unregisterHistoryDismiss('user-tools-menu');
            if (restoreFocus) toolsBtn.focus();
        };

        const openMenu = () => {
            toolsMenu.classList.remove('hidden');
            toolsBtn.setAttribute('aria-expanded', 'true');
            // Arm the Back guard on reveal: Back closes the menu (restoring
            // focus to the trigger, like Escape) instead of replaying the
            // channel entry underneath it.
            registerHistoryDismiss('user-tools-menu', () => closeMenu(true));
            // Move focus into the menu so arrow keys have a starting point.
            const items = menuItems();
            if (items.length > 0) items[0].focus();
        };

        toolsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (toolsMenu.classList.contains('hidden')) {
                openMenu();
            } else {
                closeMenu();
            }
        });
        // Capture phase: each item's own click handler opens a modal, and a
        // modal records document.activeElement as the opener it restores on
        // close. Closing from the bubble phase ran after that handler, so the
        // opener was the menu row that had just been hidden with the menu and
        // keyboard focus was stranded there. Hand focus back to the trigger
        // before the item action runs, so the modal's opener is a live control.
        // Capture phase: each item's own click handler opens a modal, and a
        // modal records document.activeElement as the opener it restores on
        // close. Closing from the bubble phase ran after that handler, so the
        // opener was the menu row that had just been hidden with the menu and
        // keyboard focus was stranded there. Hand focus back to the trigger
        // before the item action runs, so the modal's opener is a live control.
        toolsMenu.addEventListener('click', (e) => {
            if (e.target.closest('.user-tools-item')) {
                closeMenu(true);
            }
        }, true);
        document.addEventListener('click', (e) => {
            if (!toolsMenu.contains(e.target) && e.target !== toolsBtn && !toolsBtn.contains(e.target)) {
                closeMenu();
            }
        });

        // The trigger advertises role="menu" via the markup, so the open menu
        // must honour the menu-button keyboard contract: Escape closes and
        // returns focus to the trigger; arrows/Home/End rove across items.
        document.addEventListener('keydown', (e) => {
            if (toolsMenu.classList.contains('hidden')) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                closeMenu(true);
                return;
            }
            if (e.key === 'Tab') {
                // A menu is not in the tab order; Escape is the way out.
                closeMenu();
                return;
            }
            const items = menuItems();
            if (items.length === 0) return;
            const current = items.indexOf(document.activeElement);
            let next;
            if (e.key === 'ArrowDown') {
                next = current < 0 ? 0 : (current + 1) % items.length;
            } else if (e.key === 'ArrowUp') {
                next = current <= 0 ? items.length - 1 : current - 1;
            } else if (e.key === 'Home') {
                next = 0;
            } else if (e.key === 'End') {
                next = items.length - 1;
            } else {
                return;
            }
            e.preventDefault();
            items[next].focus();
        });
    }

    window.addEventListener('voice-state-changed', refreshVoiceUI);
    refreshVoiceUI();
}