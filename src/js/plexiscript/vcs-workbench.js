// VCS workbench UI: staged/unstaged sections, per-file diff preview and a
// validated commit-message editor. Pure logic lives in staging.js,
// commit-message-editor.js and vcs.js.
import { createCommit, pushCommit, diffLines, renderDiffText, diffFileBetween } from './vcs.js';
import {
  toggleStaged,
  partitionFiles,
  commitTargetFiles,
  diffStats,
  diffStatsLabel,
} from './staging.js';
import { syncStagingSummary } from './staging-summary-aria.js';
import {
  validateCommitMessage,
  commitCounter,
  commitCounterLabel,
  isOverLimit,
  commitSummary,
} from './commit-message-editor.js';
import { flagFieldError, clearFieldError } from '../app/form-field-errors.js';

export function createVcsWorkbench(ctx) {
  var MODAL_ID = ctx.MODAL_ID;
  var state = ctx.state;
  var MESSAGE_INPUT_ID = 'ps-vcs-commit-message';
  var MESSAGE_ERROR_ID = 'ps-vcs-commit-error';
  function $(...a) { return ctx.$(...a); }

  var panel = null;
  var diffPanel = null;

  function stagedIds() {
    if (!Array.isArray(state.stagedFileIds)) state.stagedFileIds = [];
    return state.stagedFileIds;
  }

  function isOpen() { return !!panel; }

  function open() {
    close();
    panel = document.createElement('div');
    panel.className = 'plexiscript-overlay plexiscript-vcs-workbench';
    panel.id = 'plexiscript-vcs-workbench';
    // The counter is a retained visual-only "N/200" span. Give it a named
    // status role so assistive tech can read what is counted; aria-live=off
    // keeps per-keystroke updates from spamming the live region. Its name is
    // rewritten alongside the text in updateMessageUI().
    panel.innerHTML =
      '<div class="plexiscript-overlay-head">' +
        '<strong role="heading" aria-level="2">Local version control</strong>' +
        '<span class="ps-vcs-summary" role="status" aria-live="polite" aria-label="0 staged \u00b7 0 unstaged"></span>' +
        '<button type="button" class="icon-btn ps-vcs-close" aria-label="Close VCS workbench">\u00d7</button>' +
      '</div>' +
      '<div class="ps-vcs-message">' +
        '<textarea class="ps-vcs-message-input" id="ps-vcs-commit-message" rows="3" placeholder="Commit message" aria-label="Commit message"></textarea>' +
        '<div class="ps-vcs-message-foot">' +
          '<span class="ps-vcs-counter" role="status" aria-live="off" aria-label="0 of 200 characters used">0/200</span>' +
          '<span class="ps-vcs-error" id="ps-vcs-commit-error" role="alert"></span>' +
          '<button type="button" class="btn btn-primary btn-sm ps-vcs-commit">Commit staged</button>' +
        '</div>' +
      '</div>' +
      '<div class="ps-vcs-section ps-vcs-staged"><h3>Staged changes</h3><div class="ps-vcs-file-list"></div></div>' +
      '<div class="ps-vcs-section ps-vcs-unstaged"><h3>Unstaged changes</h3><div class="ps-vcs-file-list"></div></div>' +
      '<div class="ps-vcs-section ps-vcs-history"><h3>History</h3><div class="ps-vcs-history-list"></div></div>';
    document.body.appendChild(panel);

    panel.querySelector('.ps-vcs-close').addEventListener('click', close);
    panel.querySelector('.ps-vcs-message-input').addEventListener('input', updateMessageUI);
    panel.querySelector('.ps-vcs-commit').addEventListener('click', commit);
    render();
    // Opened from the toolbar / Ctrl+Shift+G: land focus inside the panel so
    // keyboard users can work the commit editor and reach the Close control.
    panel.querySelector('.ps-vcs-message-input')?.focus?.();
  }

  function close() {
    if (panel) panel.remove();
    panel = null;
    closeDiff();
  }

  function updateMessageUI() {
    if (!panel) return;
    var input = panel.querySelector('.ps-vcs-message-input');
    if (!input) return;
    var validation = validateCommitMessage(input.value);
    var counter = panel.querySelector('.ps-vcs-counter');
    var errorEl = panel.querySelector('.ps-vcs-error');
    var commitBtn = panel.querySelector('.ps-vcs-commit');
    if (counter) {
      counter.textContent = commitCounter(input.value);
      counter.setAttribute('aria-label', commitCounterLabel(input.value));
      counter.classList.toggle('over-limit', isOverLimit(input.value));
    }
    // Route the visible reason through the shared field-error helper:
    // flag aria-invalid, link it via aria-describedby, announce it and
    // focus the editor; the first correction clears the whole state.
    var message = input.value.trim() ? (validation.error || '') : '';
    if (message) {
      flagFieldError(MESSAGE_INPUT_ID, MESSAGE_ERROR_ID, message);
    } else {
      clearFieldError(MESSAGE_INPUT_ID, MESSAGE_ERROR_ID);
      if (errorEl) errorEl.textContent = '';
    }
    if (commitBtn) commitBtn.disabled = !validation.valid;
  }

  function render() {
    if (!panel) return;
    var parts = partitionFiles(state.files || [], stagedIds());
    var summary = panel.querySelector('.ps-vcs-summary');
    syncStagingSummary(summary, state.files || [], stagedIds());
    renderFileSection(panel.querySelector('.ps-vcs-staged .ps-vcs-file-list'), parts.staged, true);
    renderFileSection(panel.querySelector('.ps-vcs-unstaged .ps-vcs-file-list'), parts.unstaged, false);
    renderHistory();
    updateMessageUI();
  }

  function renderFileSection(container, files, staged) {
    if (!container) return;
    container.innerHTML = '';
    if (!files.length) {
      var empty = document.createElement('div');
      empty.className = 'ps-vcs-empty';
      empty.textContent = staged ? 'Nothing staged' : 'No unstaged changes';
      container.appendChild(empty);
      return;
    }
    files.forEach(function (file) {
      var row = document.createElement('div');
      row.className = 'ps-vcs-file-row';

      var check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = staged;
      check.className = 'ps-vcs-file-check';
      check.setAttribute('aria-label', (staged ? 'Unstage ' : 'Stage ') + file.name);
      check.addEventListener('change', function () {
        state.stagedFileIds = toggleStaged(stagedIds(), file.id);
        render();
      });

      var name = document.createElement('span');
      name.className = 'ps-vcs-file-name';
      name.textContent = file.name;

      var diffBtn = document.createElement('button');
      diffBtn.type = 'button';
      diffBtn.className = 'btn btn-sm btn-secondary ps-vcs-diff-btn';
      diffBtn.textContent = 'Diff';
      diffBtn.addEventListener('click', function () { previewFileDiff(file); });

      row.appendChild(check);
      row.appendChild(name);
      row.appendChild(diffBtn);
      container.appendChild(row);
    });
  }

  function lastCommit() {
    return (state.commits || [])[0] || null;
  }

  function previewFileDiff(file) {
    flush();
    var previous = lastCommit();
    var ops = previous
      ? diffFileBetween(previous.files || [], state.files || [], file.name)
      : diffLines('', file.content || '');
    var stats = diffStats(ops);
    showDiff('Diff: ' + file.name, diffStatsLabel(stats), renderDiffText(ops));
  }

  function previewCommitDiff(commit) {
    var name = (commit.files || [])[0] ? commit.files[0].name : '';
    var ops = diffFileBetween(commit.files || [], state.files || [], name);
    showDiff(commitSummary(commit.message, (commit.files || []).length), '', renderDiffText(ops));
  }

  function showDiff(title, subtitle, text) {
    closeDiff();
    diffPanel = document.createElement('div');
    diffPanel.className = 'plexiscript-overlay plexiscript-diff-panel';
    diffPanel.id = 'plexiscript-vcs-diff';
    var head = document.createElement('div');
    head.className = 'plexiscript-overlay-head';
    var heading = document.createElement('strong');
    heading.textContent = title;
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    head.appendChild(heading);
    if (subtitle) {
      var sub = document.createElement('span');
      sub.className = 'ps-vcs-diff-stats';
      sub.textContent = subtitle;
      head.appendChild(sub);
    }
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('aria-label', 'Close diff panel');
    closeBtn.textContent = '\u00d7';
    closeBtn.addEventListener('click', closeDiff);
    head.appendChild(closeBtn);
    diffPanel.appendChild(head);
    var pre = document.createElement('pre');
    pre.className = 'plexiscript-diff-view';
    pre.textContent = text;
    diffPanel.appendChild(pre);
    document.body.appendChild(diffPanel);
    // The diff panel is opened by a Diff button click; move focus to Close
    // after mounting so keyboard users can reach and dismiss the panel.
    closeBtn.focus();
  }

  function closeDiff() {
    if (diffPanel) diffPanel.remove();
    diffPanel = null;
  }

  function renderHistory() {
    var list = panel.querySelector('.ps-vcs-history-list');
    if (!list) return;
    list.innerHTML = '';
    var commits = state.commits || [];
    if (!commits.length) {
      var empty = document.createElement('div');
      empty.className = 'ps-vcs-empty';
      empty.textContent = 'No commits yet';
      list.appendChild(empty);
      return;
    }
    commits.slice(0, 12).forEach(function (commit) {
      var row = document.createElement('div');
      row.className = 'ps-vcs-history-row';
      var label = document.createElement('span');
      label.textContent = commitSummary(commit.message, (commit.files || []).length);
      var diffBtn = document.createElement('button');
      diffBtn.type = 'button';
      diffBtn.className = 'btn btn-sm btn-secondary';
      diffBtn.textContent = 'Diff';
      diffBtn.addEventListener('click', function () { previewCommitDiff(commit); });
      row.appendChild(label);
      row.appendChild(diffBtn);
      list.appendChild(row);
    });
  }

  function flush() {
    if (typeof ctx.flushActiveFileContent === 'function') ctx.flushActiveFileContent();
  }

  function commit() {
    if (!panel) return false;
    var input = panel.querySelector('.ps-vcs-message-input');
    var validation = validateCommitMessage(input ? input.value : '');
    if (!validation.valid) {
      flagFieldError(MESSAGE_INPUT_ID, MESSAGE_ERROR_ID, validation.error);
      return false;
    }
    flush();
    var targets = commitTargetFiles(state.files || [], stagedIds());
    if (!targets.length) {
      clearFieldError(MESSAGE_INPUT_ID, MESSAGE_ERROR_ID);
      var errorEl2 = panel.querySelector('.ps-vcs-error');
      if (errorEl2) errorEl2.textContent = 'Nothing to commit.';
      return false;
    }
    var commitObj = createCommit(validation.message, targets);
    state.commits = pushCommit(state.commits || [], commitObj);
    state.stagedFileIds = [];
    state.dirty = true;
    if (typeof ctx.persistSnapshot === 'function') ctx.persistSnapshot(true);
    if (typeof window.showToast === 'function') {
      window.showToast('Committed ' + targets.length + ' file(s)', 'success');
    }
    if (input) input.value = '';
    render();
    return true;
  }

  function destroy() {
    close();
  }

  return {
    open,
    close,
    render,
    commit,
    previewFileDiff,
    previewCommitDiff,
    updateMessageUI,
    isOpen,
    destroy,
  };
}

export default { createVcsWorkbench };
