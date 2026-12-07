// Split editor view: a secondary editable pane beside the CodeMirror primary.
import { secondaryFileFor, swapActiveId } from './split.js';
import { setTogglePressed } from './toggle-aria.js';

export function createSplitView(ctx) {
    const MODAL_ID = ctx.MODAL_ID;
    const state = ctx.state;
    function $(...a) { return ctx.$(...a); }
    function switchActiveFile(...a) { return ctx.switchActiveFile(...a); }
    function markFileDirty(...a) { return ctx.markFileDirty(...a); }

    function container() { return $(MODAL_ID + '-container'); }

    function toggleSplitView() {
        state.splitView = !state.splitView;
        var box = container();
        if (box) box.classList.toggle('plexiscript-split', !!state.splitView);
        var btn = $(MODAL_ID + '-split-view');
        if (btn) {
            btn.classList.toggle('active', !!state.splitView);
            setTogglePressed(btn, !!state.splitView);
        }
        if (state.splitView) {
            var secondary = secondaryFileFor(state.files, state.activeFileId);
            if (!secondary) {
                state.splitView = false;
                if (box) box.classList.remove('plexiscript-split');
                if (btn) {
                    btn.classList.remove('active');
                    setTogglePressed(btn, false);
                }
                if (typeof window.showToast === 'function') {
                    window.showToast('Add another file before splitting the editor.', 'info');
                }
                return;
            }
            state.splitFileId = secondary.id;
        }
        renderSplitView();
    }

    function renderSplitView() {
        var box = container();
        if (!box) return;
        var pane = $(MODAL_ID + '-split-pane');
        if (!state.splitView) { if (pane) pane.remove(); return; }
        if (!pane) {
            pane = document.createElement('div');
            pane.className = 'plexiscript-split-pane';
            pane.id = MODAL_ID + '-split-pane';
            box.appendChild(pane);
        }
        pane.innerHTML = '';
        var head = document.createElement('div');
        head.className = 'plexiscript-split-head';
        var select = document.createElement('select');
        select.className = 'plexiscript-split-select';
        select.setAttribute('aria-label', 'File in secondary editor');
        (state.files || []).forEach(function (file) {
            var option = document.createElement('option');
            option.value = file.id;
            option.textContent = file.name;
            option.selected = file.id === state.splitFileId;
            select.appendChild(option);
        });
        select.addEventListener('change', function () {
            state.splitFileId = this.value;
            renderSplitView();
        });
        var swapBtn = document.createElement('button');
        swapBtn.type = 'button';
        swapBtn.className = 'plexiscript-tb-btn';
        swapBtn.title = 'Open secondary file in primary editor';
        swapBtn.textContent = '\u21c4';
        swapBtn.addEventListener('click', function () {
            var next = swapActiveId(state.activeFileId, state.splitFileId);
            var previous = state.activeFileId;
            state.splitFileId = previous;
            switchActiveFile(next);
            renderSplitView();
        });
        head.appendChild(select);
        head.appendChild(swapBtn);
        pane.appendChild(head);

        var secondary = (state.files || []).find(function (f) { return f.id === state.splitFileId; }) ||
            secondaryFileFor(state.files, state.activeFileId);
        if (!secondary) {
            state.splitView = false;
            box.classList.remove('plexiscript-split');
            pane.remove();
            return;
        }
        state.splitFileId = secondary.id;
        var editor = document.createElement('textarea');
        editor.className = 'plexiscript-split-editor';
        editor.setAttribute('aria-label', 'Secondary editor for ' + secondary.name);
        editor.spellcheck = false;
        editor.value = secondary.content || '';
        editor.addEventListener('input', function () {
            secondary.content = this.value;
            markFileDirty(secondary.id, true);
            state.dirty = true;
        });
        pane.appendChild(editor);
    }

    return { toggleSplitView, renderSplitView };
}
