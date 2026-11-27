// Extracted verbatim from plexiscript.js (lines 1205-1355)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { setContent as setContentModule, setLanguage as setLanguageModule } from "../plexiscript/editor.js";
import { createCommit, pushCommit, sanitizeCommits, renderDiffText, diffFileBetween } from "../plexiscript/vcs.js";
import { validateCommitMessage } from "../plexiscript/commit-message.js";
import { formatVcsCommitTimestamp } from "./vcs-commit-date.js";

export function createVcsPanel(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function escapeHtmlText(...a) { return ctx.escapeHtmlText(...a); }
  function detectLanguage(...a) { return ctx.detectLanguage(...a); }
  function updateCursorPosition(...a) { return ctx.updateCursorPosition(...a); }
  function syncContentBaseline(...a) { return ctx.syncContentBaseline(...a); }
  function currentActiveFile(...a) { return ctx.currentActiveFile(...a); }
  function flushActiveFileContent(...a) { return ctx.flushActiveFileContent(...a); }
  function renderFileTabs(...a) { return ctx.renderFileTabs(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }

  // ---- Local version control --------------------------------------------

  function makeOverlayPanel(className) {
    var existing = document.querySelector("." + className);
    if (existing) existing.remove();
    var panel = document.createElement("div");
    panel.className = "plexiscript-overlay " + className;
    document.body.appendChild(panel);
    return panel;
  }

  function openCommitPanel() {
    var panel = makeOverlayPanel("plexiscript-commit-panel");
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = '<strong role="heading" aria-level="2">Local version control</strong>';
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.setAttribute("aria-label", "Close commit panel");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", function () { panel.remove(); });
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var form = document.createElement("div");
    form.className = "plexiscript-commit-form";
    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Commit message";
    input.setAttribute("aria-label", "Commit message");
    var commitBtn = document.createElement("button");
    commitBtn.type = "button";
    commitBtn.className = "btn btn-primary btn-sm";
    commitBtn.textContent = "Commit";
    commitBtn.addEventListener("click", function () {
      var check = validateCommitMessage(input.value);
      if (!check.valid) {
        if (typeof window.showToast === "function") window.showToast(check.error, "error");
        input.focus();
        return;
      }
      commitCurrentState(check.message);
      renderCommitList(panel);
      input.value = "";
    });
    var previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "btn btn-secondary btn-sm";
    previewBtn.textContent = "Preview changes";
    previewBtn.addEventListener("click", function () {
      flushActiveFileContent();
      var last = state.commits.length ? state.commits[state.commits.length - 1] : null;
      var from = last ? (last.files || []) : [];
      var ops = diffFileBetween(from, state.files, null);
      showUncommittedDiff(ops);
    });
    form.appendChild(input);
    form.appendChild(previewBtn);
    form.appendChild(commitBtn);
    panel.appendChild(form);
    // The Commit trigger lives in the toolbar, far from this overlay in
    // DOM order. Land focus on the message field on open so keyboard users
    // can type and dismiss the panel without a long Tab tour.
    input.focus();

    var list = document.createElement("div");
    list.className = "plexiscript-commit-list";
    list.setAttribute("tabindex", "0");
    list.setAttribute("role", "region");
    list.setAttribute("aria-label", "Local version control commit history");
    panel.appendChild(list);
    renderCommitList(panel);
  }

  function showUncommittedDiff(ops) {
    var panel = makeOverlayPanel("plexiscript-diff-panel");
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = '<strong role="heading" aria-level="2">Uncommitted changes</strong>';
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.setAttribute("aria-label", "Close uncommitted changes");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", function () { panel.remove(); });
    head.appendChild(closeBtn);
    panel.appendChild(head);
    // Diff panels are opened by a click on a commit/restore row. Move focus
    // to the Close control so the new panel is reachable and dismissable.
    closeBtn.focus();
    var pre = document.createElement("pre");
    pre.className = "plexiscript-diff-view";
    pre.setAttribute("tabindex", "0");
    pre.setAttribute("role", "region");
    pre.setAttribute("aria-label", "Uncommitted changes diff");
    pre.textContent = renderDiffText(ops || []) || "(no changes since the last commit)";
    panel.appendChild(pre);
  }

  function commitCurrentState(message) {
    flushActiveFileContent();
    var commit = createCommit(message || "Snapshot", state.files);
    state.commits = pushCommit(state.commits, commit);
    state.dirty = true;
    persistSnapshot(true);
    if (typeof window.showToast === "function") {
      window.showToast("Committed " + state.files.length + " file(s)", "success");
    }
  }

  function renderCommitList(panel) {
    var list = panel.querySelector(".plexiscript-commit-list");
    if (!list) return;
    list.innerHTML = "";
    if (!state.commits.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscript-overlay-empty";
      empty.textContent = "No commits yet. Make a commit to snapshot this project.";
      list.appendChild(empty);
      return;
    }
    for (var i = 0; i < state.commits.length; i++) {
      (function (commit) {
        var row = document.createElement("div");
        row.className = "plexiscript-commit-row";
        var meta = document.createElement("div");
        meta.className = "plexiscript-commit-meta";
        var when = new Date(Number(commit.timestamp) || Date.now());
        var message = document.createElement("strong");
        message.textContent = commit.message || "Commit";
        var stamp = document.createElement("span");
        stamp.textContent = formatVcsCommitTimestamp(when.getTime());
        meta.appendChild(message);
        meta.appendChild(stamp);
        row.appendChild(meta);
        var diffBtn = document.createElement("button");
        diffBtn.type = "button";
        diffBtn.className = "btn btn-secondary btn-sm";
        diffBtn.textContent = "Diff";
        diffBtn.addEventListener("click", function () { viewCommitDiff(commit); });
        row.appendChild(diffBtn);
        var restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn btn-secondary btn-sm";
        restoreBtn.textContent = "Restore";
        restoreBtn.addEventListener("click", function () { restoreCommit(commit); panel.remove(); });
        row.appendChild(restoreBtn);
        list.appendChild(row);
      })(state.commits[i]);
    }
  }

  function viewCommitDiff(commit) {
    flushActiveFileContent();
    var active = currentActiveFile();
    var name = active ? active.name : null;
    var ops = diffFileBetween(commit.files || [], state.files, name);
    var panel = makeOverlayPanel("plexiscript-diff-panel");
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = '<strong role="heading" aria-level="2">Diff: ' + escapeHtmlText(name || "") + "</strong>";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.setAttribute("aria-label", "Close file diff");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", function () { panel.remove(); });
    head.appendChild(closeBtn);
    panel.appendChild(head);
    // Diff panels are opened by a click on a commit/restore row. Move focus
    // to the Close control so the new panel is reachable and dismissable.
    closeBtn.focus();
    var pre = document.createElement("pre");
    pre.className = "plexiscript-diff-view";
    pre.setAttribute("tabindex", "0");
    pre.setAttribute("role", "region");
    pre.setAttribute("aria-label", "Commit diff");
    pre.textContent = renderDiffText(ops);
    panel.appendChild(pre);
  }

  function restoreCommit(commit) {
    // Inline confirmation replaces the blocking window.confirm dialog.
    var panel = document.querySelector(".plexiscript-commit-panel");
    if (!panel) return;
    var existing = panel.querySelector(".plexiscript-restore-confirm");
    if (existing) existing.remove();
    var confirm = document.createElement("div");
    confirm.className = "plexiscript-restore-confirm";
    confirm.setAttribute("role", "alertdialog");
    var label = document.createElement("span");
    label.textContent = "Restore this commit? Current files will be replaced.";
    var yes = document.createElement("button");
    yes.type = "button";
    yes.className = "btn btn-primary btn-sm";
    yes.textContent = "Restore";
    var no = document.createElement("button");
    no.type = "button";
    no.className = "btn btn-secondary btn-sm";
    no.textContent = "Cancel";
    no.addEventListener("click", function () { confirm.remove(); });
    yes.addEventListener("click", function () { confirm.remove(); applyRestore(commit); });
    confirm.appendChild(label);
    confirm.appendChild(yes);
    confirm.appendChild(no);
    panel.appendChild(confirm);
  }

  function applyRestore(commit) {
    var files = sanitizeCommits([commit])[0];
    var restored = (files && files.files ? files.files : []).map(function (f) {
      return { id: "f" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6), name: f.name, content: f.content };
    });
    if (!restored.length) {
      if (typeof window.showToast === "function") window.showToast("Commit has no files to restore.", "warning");
      return;
    }
    state.files = restored;
    state.activeFileId = restored[0].id;
    var file = restored[0];
    setContentModule(file.content || "");
    syncContentBaseline();
    state.filename = file.name;
    state.language = detectLanguage(file.name);
    setLanguageModule(state.language);
    var langSelect = $(MODAL_ID + "-language");
    if (langSelect) langSelect.value = state.language;
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
    if (typeof window.showToast === "function") window.showToast("Restored commit", "success");
  }


  return {
    makeOverlayPanel,
    openCommitPanel,
    showUncommittedDiff,
    commitCurrentState,
    renderCommitList,
    viewCommitDiff,
    restoreCommit,
    applyRestore,
  };
}
