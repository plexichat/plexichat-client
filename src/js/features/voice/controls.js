/**
 * Wire voice controls (mic, deafen, tools menu) in the user panel
 * @module features/voice/controls
 */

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
        micBtn.title = pttMode ? 'Hold V to speak (PTT)' : (muted ? 'Unmute microphone' : 'Mute microphone');
    }
    if (deafenBtn && vm) {
        const deaf = !!vm.isDeafened;
        deafenBtn.classList.toggle('active', deaf);
        deafenBtn.setAttribute('aria-pressed', String(deaf));
        const icon = deafenBtn.querySelector('i');
        if (icon) icon.className = deaf ? 'ph ph-ear-slash' : 'ph ph-headphones';
        deafenBtn.title = deaf ? 'Undeafen' : 'Deafen';
    }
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
        toolsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = !toolsMenu.classList.contains('hidden');
            if (open) {
                toolsMenu.classList.add('hidden');
                toolsBtn.setAttribute('aria-expanded', 'false');
            } else {
                toolsMenu.classList.remove('hidden');
                toolsBtn.setAttribute('aria-expanded', 'true');
            }
        });
        toolsMenu.addEventListener('click', (e) => {
            if (e.target.closest('.user-tools-item')) {
                toolsMenu.classList.add('hidden');
                toolsBtn.setAttribute('aria-expanded', 'false');
            }
        });
        document.addEventListener('click', (e) => {
            if (!toolsMenu.contains(e.target) && e.target !== toolsBtn && !toolsBtn.contains(e.target)) {
                toolsMenu.classList.add('hidden');
                toolsBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }

    window.addEventListener('voice-state-changed', refreshVoiceUI);
    refreshVoiceUI();
}