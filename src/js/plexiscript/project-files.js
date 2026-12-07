// Extracted verbatim from plexiscript.js (lines 855-1204)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, setContent as setContentModule, setLanguage as setLanguageModule } from "../plexiscript/editor.js";
import { upsertFile, removeFile } from "../plexiscript/project.js";
import { openFileFromDisk } from "../plexiscript/file-handlers.js";
import { sanitizePath, detectBinary, MAX_FILE_SIZE } from "../plexiscript/security.js";
import { validateFileNameInput } from "../plexiscript/file-name.js";
import { flagFieldError, clearFieldError } from "../app/form-field-errors.js";
import { setFileDirty, clearAllDirty } from "../plexiscript/tabs.js";
import { getStashItems, uploadStashFile, createStashDownloadTicket, redeemStashDownloadTicket } from "../api/stash.js";

export function createProjectFiles(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function detectLanguage(...a) { return ctx.detectLanguage(...a); }
  function updateCursorPosition(...a) { return ctx.updateCursorPosition(...a); }
  function syncContentBaseline(...a) { return ctx.syncContentBaseline(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }

  // File-tab reordering (drop and Alt+Arrow), closing and renaming used to
  // happen with no spoken feedback. Mirror the launcher's polite live region
  // so screen-reader users hear which file moved, was closed or was renamed.
  // One region is reused for every re-render, and identical consecutive
  // messages are suppressed so repeated actions cannot double-announce.
  var reorderLive = typeof document !== 'undefined' ? document.createElement('div') : null;
  if (reorderLive) {
    reorderLive.className = 'suite-sr-only plexiscript-file-tab-announcer';
    reorderLive.setAttribute('role', 'status');
    reorderLive.setAttribute('aria-live', 'polite');
    reorderLive.setAttribute('aria-atomic', 'true');
  }
  var lastReorderAnnouncement = '';
  function announceReorder(message) {
    if (!reorderLive || message === lastReorderAnnouncement) return;
    lastReorderAnnouncement = message;
    reorderLive.textContent = message;
  }

  // ---- Multi-file project ------------------------------------------------

  function currentActiveFile() {
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === state.activeFileId) return state.files[i];
    }
    return state.files.length ? state.files[0] : null;
  }

  function flushActiveFileContent() {
    var file = currentActiveFile();
    if (file) file.content = getContentModule();
  }

  function renderFileTabs() {
    var tabs = $(MODAL_ID + "-file-tabs");
    if (!tabs) return;
    // The file tabs are a segmented control: expose the tablist role and a
    // name so assistive tech can announce the aria-selected state written
    // on each tab below. Without this the active file was class-only.
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Open files");
    tabs.innerHTML = "";
    // renderFileTabs() clears the container on each render; re-attach the single
    // announcer so its live region survives re-renders without duplicating.
    if (reorderLive && !reorderLive.parentNode) tabs.appendChild(reorderLive);
    // One shared helper clears the visual drop marker from every tab so only
    // the tab under the pointer advertises where the dragged file will land.
    function clearDropTargets() {
      var marked = tabs.querySelectorAll(".plexiscript-file-tab.drop-target");
      for (var m = 0; m < marked.length; m++) marked[m].classList.remove("drop-target");
    }
    for (var i = 0; i < state.files.length; i++) {
      (function (file, index) {
        var tab = document.createElement("div");
        var active = file.id === state.activeFileId;
        tab.className = "plexiscript-file-tab" + (active ? " active" : "");
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.title = file.name + " (Drag or Alt+Arrow to reorder · double-click to rename)";
        tab.draggable = true;
        // Roving tabindex: only the active tab is a Tab stop. renderFileTabs()
        // rebuilds every tab, so deriving this from `active` keeps exactly one
        // stop after every switch, close and reorder.
        tab.tabIndex = active ? 0 : -1;
        tab.setAttribute("data-file-id", file.id);
        // The Alt+Arrow reorder handler below is otherwise invisible to
        // assistive tech: a title tooltip is not reliably announced when
        // the tab receives keyboard focus. Advertise the same shortcuts.
        tab.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowLeft Alt+ArrowDown Alt+ArrowRight");
        var label = document.createElement("span");
        label.className = "plexiscript-file-tab-label";
        label.textContent = file.name;
        label.addEventListener("click", function () { switchActiveFile(file.id); });
        label.addEventListener("dblclick", function (e) {
          e.preventDefault();
          e.stopPropagation();
          beginInlineRename(file.id, tab);
        });
        var close = document.createElement("button");
        close.type = "button";
        close.className = "plexiscript-file-tab-close";
        close.setAttribute("aria-label", "Close " + file.name);
        close.textContent = "\u00d7";
        close.addEventListener("click", function () { deleteFile(file.id); });
        tab.addEventListener("dragstart", function (e) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", file.id);
          tab.classList.add("dragging");
        });
        tab.addEventListener("dragend", function () {
          tab.classList.remove("dragging");
          clearDropTargets();
        });
        tab.addEventListener("dragenter", function (e) {
          e.preventDefault();
          clearDropTargets();
          tab.classList.add("drop-target");
        });
        tab.addEventListener("dragover", function (e) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          clearDropTargets();
          tab.classList.add("drop-target");
        });
        tab.addEventListener("dragleave", function () {
          tab.classList.remove("drop-target");
        });
        tab.addEventListener("drop", function (e) {
          e.preventDefault();
          clearDropTargets();
          var fromId = e.dataTransfer.getData("text/plain");
          if (fromId && fromId !== file.id) reorderFiles(fromId, file.id);
        });
        tab.addEventListener("keydown", function (keyEvent) {
          if (keyEvent.altKey && (
            keyEvent.key === "ArrowUp" || keyEvent.key === "ArrowLeft"
            || keyEvent.key === "ArrowDown" || keyEvent.key === "ArrowRight"
          )) {
            // Same reorder routine as the drop path, so keyboard and mouse
            // moves persist the order identically.
            var backwards = keyEvent.key === "ArrowUp" || keyEvent.key === "ArrowLeft";
            var to = index + (backwards ? -1 : 1);
            if (to < 0 || to >= state.files.length) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            var targetFile = state.files[to];
            if (!targetFile || targetFile.id === file.id) return;
            reorderFiles(file.id, targetFile.id);
            // renderFileTabs replaces the focused tab; restore focus to the
            // moved file so repeated presses keep working.
            var moved = tabs.querySelector('[data-file-id="' + file.id + '"]');
            if (moved) moved.focus();
          }
        });
        // The clickable label span has no keyboard equivalent of its own, so
        // expose Enter/Space activation on the focusable tab host. This runs
        // the same switchActiveFile() state path as a pointer click, then
        // restores focus to the freshly re-rendered tab (renderFileTabs
        // replaces every tab node on each render).
        tab.addEventListener("keydown", function (activateEvent) {
          // The close control is a native <button> inside this tab host. Its
          // Enter/Space keydown bubbles here; consuming it would cancel the
          // button's own click and leave keyboard users unable to close a
          // file. Only handle activation keys aimed at the tab itself (or an
          // event with no explicit target, as some harnesses dispatch).
          if (activateEvent.target && activateEvent.target !== tab) return;
          if (activateEvent.key !== "Enter" && activateEvent.key !== " ") return;
          activateEvent.preventDefault();
          activateEvent.stopPropagation();
          switchActiveFile(file.id);
          var activated = tabs.querySelector('[data-file-id="' + file.id + '"]');
          if (activated) activated.focus();
        });
        // UX-118: complete the ARIA tabs keyboard contract. Only the single
        // Tab stop (the active tab) originates navigation. Arrows move focus
        // and activate with wrapping, Home/End jump to the ends, and the
        // re-render keeps aria-selected + the roving Tab stop in sync. Alt+Arrow
        // stays reserved for reordering (handled above); modified keys are
        // ignored so browser/AT chords keep working.
        tab.addEventListener("keydown", function (navEvent) {
          if (navEvent.altKey || navEvent.ctrlKey || navEvent.metaKey || navEvent.shiftKey) return;
          if (tab.tabIndex !== 0) return;
          var to;
          switch (navEvent.key) {
            case "ArrowRight":
            case "ArrowDown": to = (index + 1) % state.files.length; break;
            case "ArrowLeft":
            case "ArrowUp": to = (index - 1 + state.files.length) % state.files.length; break;
            case "Home": to = 0; break;
            case "End": to = state.files.length - 1; break;
            default: return;
          }
          navEvent.preventDefault();
          navEvent.stopPropagation();
          var targetFile = state.files[to];
          if (!targetFile || targetFile.id === file.id) return;
          switchActiveFile(targetFile.id);
          var focused = tabs.querySelector('[data-file-id="' + targetFile.id + '"]');
          if (focused && typeof focused.focus === "function") focused.focus();
        });

        var dirty = document.createElement("span");
        dirty.className = "plexiscript-file-tab-dirty" + (file.dirty ? " visible" : "");
        dirty.title = "Unsaved changes";
        dirty.setAttribute("aria-label", "Unsaved changes");
        dirty.textContent = "\u25cf";
        tab.appendChild(label);
        tab.appendChild(dirty);
        tab.appendChild(close);
        tabs.appendChild(tab);
      })(state.files[i], i);
    }
  }

  // Inline rename: the tab label becomes a text input. Enter/blur commits after
  // validation; Escape cancels. No blocking window.prompt, and invalid names
  // keep the editor focused so the user can correct them in place.
  function beginInlineRename(id, tab) {
    if (!tab || tab.querySelector(".plexiscript-file-tab-input")) return;
    var file = state.files.find(function (f) { return f.id === id; });
    var label = tab.querySelector(".plexiscript-file-tab-label");
    if (!file || !label) return;
    tab.classList.add("renaming");
    var input = document.createElement("input");
    input.type = "text";
    input.className = "plexiscript-file-tab-input";
    input.id = "plexiscript-file-rename-input";
    input.value = file.name;
    input.setAttribute("aria-label", "File name");
    // In-context error node for the shared field-error helper: the visible
    // reason is linked to this control via aria-describedby/aria-invalid
    // instead of living only in an unassociated toast.
    var renameError = document.createElement("small");
    renameError.id = "plexiscript-file-rename-error";
    renameError.className = "plexiscript-file-tab-error";
    label.replaceWith(input);
    input.parentNode.insertBefore(renameError, input.nextSibling);
    input.focus();
    input.select();
    var finished = false;
    function finish(commit) {
      if (finished) return;
      if (!commit) { finished = true; renderFileTabs(); return; }
      var check = validateFileNameInput(input.value, state.files, id);
      if (!check.valid) {
        // Toast-only feedback left the editor unflagged and unlinked. Reuse the
        // shared helper: flag aria-invalid, link + announce the visible reason,
        // focus the offending control, and clear on the first correction.
        flagFieldError(input.id, renameError.id, check.error);
        input.select();
        if (typeof window.showToast === "function") window.showToast(check.error, "error");
        return;
      }
      clearFieldError(input.id, renameError.id);
      finished = true;
      applyRename(id, check.name);
    }
    input.addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", function () { finish(true); });
    return input;
  }

  function applyRename(id, name) {
    var file = state.files.find(function (f) { return f.id === id; });
    if (!file || file.name === name) { renderFileTabs(); return; }
    // Preserve content: upsertFile overwrites content when it is omitted.
    var result = upsertFile(state.files, { id: id, name: name, content: file.content });
    if (result.error) {
      if (typeof window.showToast === "function") window.showToast(result.error, "error");
      renderFileTabs();
      return;
    }
    state.files = result.files;
    if (id === state.activeFileId) {
      state.filename = name;
      state.language = detectLanguage(name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateStatusBar();
    state.dirty = true;
    // The renamed tab is replaced by renderFileTabs(), so the new name needs
    // to be spoken explicitly. Reuse the one polite tab announcer; its guard
    // stops duplicate announcements instead of adding a second live region.
    announceReorder('Renamed file to ' + name);
  }

  function renameFile(id) {
    var tabs = $(MODAL_ID + "-file-tabs");
    if (!tabs) return;
    var target = tabs.querySelector('[data-file-id="' + id + '"]');
    if (target) beginInlineRename(id, target);
  }

  // Per-tab unsaved marker. Only the indicator DOM is touched on each keystroke
  // so typing never rebuilds the tabs (and never disrupts inline rename).
  function markFileDirty(id, dirty) {
    var target = (state.files || []).find(function (f) { return f.id === id; });
    if (!target || !!target.dirty === !!dirty) return;
    state.files = setFileDirty(state.files, id, dirty);
    var tabs = $(MODAL_ID + "-file-tabs");
    if (!tabs) return;
    var tab = tabs.querySelector('[data-file-id="' + id + '"]');
    if (!tab) return;
    var dot = tab.querySelector(".plexiscript-file-tab-dirty");
    if (!dot) {
      dot = document.createElement("span");
      dot.className = "plexiscript-file-tab-dirty";
      dot.title = "Unsaved changes";
      dot.setAttribute("aria-label", "Unsaved changes");
      dot.textContent = "\u25cf";
      var closeBtn = tab.querySelector(".plexiscript-file-tab-close");
      tab.insertBefore(dot, closeBtn);
    }
    dot.classList.toggle("visible", !!dirty);
    tab.classList.toggle("dirty", !!dirty);
  }

  function markActiveFileDirty() { markFileDirty(state.activeFileId, true); }

  function clearFileDirtyFlags() {
    state.files = clearAllDirty(state.files);
    var tabs = $(MODAL_ID + "-file-tabs");
    if (!tabs) return;
    tabs.querySelectorAll(".plexiscript-file-tab").forEach(function (tab) {
      tab.classList.remove("dirty");
      var dot = tab.querySelector(".plexiscript-file-tab-dirty");
      if (dot) dot.classList.remove("visible");
    });
  }

  function reorderFiles(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    var fromIdx = state.files.findIndex(function (f) { return f.id === fromId; });
    var toIdx = state.files.findIndex(function (f) { return f.id === toId; });
    if (fromIdx === -1 || toIdx === -1) return;
    var moved = state.files.splice(fromIdx, 1)[0];
    state.files.splice(toIdx, 0, moved);
    renderFileTabs();
    state.dirty = true;
    // Derive the relation from the resulting order so the spoken text matches
    // what the user sees for both the drop and Alt+Arrow paths.
    var target = state.files.find(function (f) { return f.id === toId; });
    var relation = state.files.indexOf(moved) < state.files.indexOf(target) ? 'before' : 'after';
    announceReorder('Moved ' + (moved.name || fromId) + ' ' + relation + ' ' + (target && target.name || toId));
  }

  function switchActiveFile(id) {
    if (!id || id === state.activeFileId) return;
    flushActiveFileContent();
    state.activeFileId = id;
    var file = currentActiveFile();
    if (file) {
      setContentModule(file.content || "");
      syncContentBaseline();
      state.filename = file.name;
      state.language = detectLanguage(file.name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
  }

  function addNewFile() {
    // Seed a unique placeholder name, then immediately open the inline editor
    // on the new tab (same rename UI, same validation - no window.prompt).
    var name = "file-" + (state.files.length + 1) + ".js";
    var n = 2;
    while (state.files.some(function (f) { return f.name === name; })) {
      name = "file-" + (state.files.length + n) + ".js";
      n += 1;
    }
    var result = upsertFile(state.files, { name: name, content: "" });
    if (result.error) {
      if (typeof window.showToast === "function") window.showToast(result.error, "error");
      return;
    }
    flushActiveFileContent();
    state.files = result.files;
    state.activeFileId = result.id;
    var file = currentActiveFile();
    if (file) {
      setContentModule("");
      syncContentBaseline();
      state.filename = file.name;
      state.language = detectLanguage(file.name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
    var tabs = $(MODAL_ID + "-file-tabs");
    if (tabs) {
      var newTab = tabs.querySelector('[data-file-id="' + result.id + '"]');
      if (newTab) beginInlineRename(result.id, newTab);
    }
  }

  function openFileFromDiskAction() {
    openFileFromDisk().then(function (file) {
      if (!file) return;
      if (file.size != null && file.size > MAX_FILE_SIZE) {
        if (typeof window.showToast === "function") window.showToast("File exceeds the " + (MAX_FILE_SIZE / 1024 / 1024) + "MB limit.", "error");
        return;
      }
      if (detectBinary(file.content)) {
        if (typeof window.showToast === "function") window.showToast("Binary files cannot be opened in the editor.", "error");
        return;
      }
      var name = sanitizePath(file.name) || "imported.txt";
      var result = upsertFile(state.files, { name: name, content: file.content || "" });
      if (result.error) {
        if (typeof window.showToast === "function") window.showToast(result.error, "error");
        return;
      }
      flushActiveFileContent();
      state.files = result.files;
      state.activeFileId = result.id;
      var opened = currentActiveFile();
      if (opened) {
        setContentModule(opened.content || "");
        syncContentBaseline();
        state.filename = opened.name;
        state.language = detectLanguage(opened.name);
        setLanguageModule(state.language);
        var langSelect = $(MODAL_ID + "-language");
        if (langSelect) langSelect.value = state.language;
      }
      renderFileTabs();
      updateCursorPosition();
      updateStatusBar();
      state.dirty = true;
      if (typeof window.showToast === "function") window.showToast("Opened " + name, "success");
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not open file: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function utf8ToBase64(str) {
    var bytes = new TextEncoder().encode(String(str == null ? "" : str));
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function insertFileIntoProject(name, content, sourceLabel) {
    var result = upsertFile(state.files, { name: name, content: content || "" });
    if (result.error) {
      if (typeof window.showToast === "function") window.showToast(result.error, "error");
      return;
    }
    flushActiveFileContent();
    state.files = result.files;
    state.activeFileId = result.id;
    var file = currentActiveFile();
    if (file) {
      setContentModule(file.content || "");
      syncContentBaseline();
      state.filename = file.name;
      state.language = detectLanguage(file.name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
    if (typeof window.showToast === "function") window.showToast(sourceLabel + ": " + name, "success");
  }

  function saveToStash() {
    if (!state.editor) return;
    var content = getContentModule();
    var filename = state.filename || "untitled.txt";
    uploadStashFile({
      title: filename,
      filename: filename,
      content: utf8ToBase64(content),
      content_type: "text/plain",
      scope: "personal",
    }).then(function (res) {
      if (res && res.error) {
        if (typeof window.showToast === "function") window.showToast("Could not save to Stash: " + (res.error.message || "request failed"), "error");
        return;
      }
      if (typeof window.showToast === "function") window.showToast("Saved " + filename + " to PlexiStash", "success");
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not save to Stash: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function openFromStash() {
    getStashItems({ limit: 50 }).then(function (res) {
      if (res && res.error) {
        if (typeof window.showToast === "function") window.showToast("Could not list Stash items: " + (res.error.message || "request failed"), "error");
        return;
      }
      var items = Array.isArray(res && res.items) ? res.items : [];
      items = items.filter(function (it) { return it && it.item_type === "file" && it.media_object_id; });
      if (!items.length) {
        if (typeof window.showToast === "function") window.showToast("No Stash files to open.", "info");
        return;
      }
      openStashPicker(items);
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not list Stash items: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  var stashPickerOpener = null;

  function openStashPicker(items) {
    // Remember the control that opened the picker so dismissal can hand focus
    // back instead of dropping it on <body> when the focused node is removed.
    // A re-open while the picker still holds focus keeps the original opener.
    var active = typeof document !== 'undefined' ? document.activeElement : null;
    var existing = document.getElementById("plexiscript-stash-picker");
    var inside = !!(existing && existing.contains && active && existing.contains(active));
    var priorOpener = stashPickerOpener;
    closeStashPicker();
    stashPickerOpener = inside ? priorOpener
      : (active && active !== document.body && active !== document.documentElement &&
         typeof active.focus === 'function' ? active : null);
    var panel = document.createElement("div");
    panel.className = "plexiscript-overlay plexiscript-stash-picker";
    panel.id = "plexiscript-stash-picker";
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = '<span role="heading" aria-level="2">Open from PlexiStash</span>';
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.setAttribute("aria-label", "Close PlexiStash picker");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", function () { closeStashPicker(true); });
    head.appendChild(closeBtn);
    panel.appendChild(head);
    var list = document.createElement("div");
    list.className = "plexiscript-stash-list";
    items.forEach(function (it) {
      var meta = it.metadata && typeof it.metadata === "object" ? it.metadata : {};
      var row = document.createElement("button");
      row.type = "button";
      row.className = "plexiscript-stash-row";
      var title = document.createElement("span");
      title.className = "plexiscript-stash-row-title";
      title.textContent = it.title || "Untitled";
      var sub = document.createElement("span");
      sub.className = "plexiscript-stash-row-sub";
      sub.textContent = meta.content_type || "file";
      row.appendChild(title);
      row.appendChild(sub);
      row.addEventListener("click", function () { fetchStashFile(it); });
      list.appendChild(row);
    });
    panel.appendChild(list);
    document.body.appendChild(panel);
    // The "Open from PlexiStash" toolbar button is in the editor chrome, far
    // from this body-appended overlay in DOM order. Land focus on the named
    // Close control on open so keyboard users can reach the Stash rows and
    // dismiss the picker without tabbing through the whole page. The opener
    // captured above is still restored on close.
    if (closeBtn && typeof closeBtn.focus === "function") closeBtn.focus();
  }

  function closeStashPicker(restoreFocus = false) {
    var panel = document.getElementById("plexiscript-stash-picker");
    var focusInside = !!(panel && panel.contains && panel.contains(document.activeElement));
    if (panel) panel.remove();
    var previous = stashPickerOpener;
    stashPickerOpener = null;
    // Removing a focused header button or row drops focus to <body>; hand it
    // back to the invoking control on explicit dismissal.
    if (restoreFocus && focusInside && previous && previous.isConnected !== false &&
        typeof previous.focus === 'function' &&
        (typeof document.contains !== 'function' || document.contains(previous))) {
      previous.focus();
    }
  }

  function fetchStashFile(item) {
    closeStashPicker(true);
    createStashDownloadTicket(item.id).then(function (res) {
      if (res && res.error) throw new Error(res.error.message || "could not create download ticket");
      var ticket = res.ticket || (res.data && res.data.ticket);
      return redeemStashDownloadTicket(ticket);
    }).then(function (redeemed) {
      if (redeemed && redeemed.error) throw new Error(redeemed.error.message || "download denied");
      var mediaUrl = redeemed.media_url || (redeemed.data && redeemed.data.media_url);
      if (!mediaUrl) throw new Error("no downloadable content");
      return fetch(mediaUrl).then(function (r) { return r.text(); });
    }).then(function (text) {
      insertFileIntoProject(item.title || "stash.txt", text, "Opened from Stash");
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not open from Stash: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function deleteFile(id) {
    if (state.files.length <= 1) {
      if (typeof window.showToast === "function") window.showToast("A project needs at least one file.", "warning");
      return;
    }
    var closed = state.files.find(function (f) { return f.id === id; });
    var closedName = closed ? closed.name : '';
    var result = removeFile(state.files, id);
    state.files = result.files;
    if (id === state.activeFileId) {
      state.activeFileId = result.activeId;
      var file = currentActiveFile();
      if (file) {
        setContentModule(file.content || "");
        syncContentBaseline();
        state.filename = file.name;
        state.language = detectLanguage(file.name);
        setLanguageModule(state.language);
        var langSelect = $(MODAL_ID + "-language");
        if (langSelect) langSelect.value = state.language;
      }
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
    // renderFileTabs() replaces every tab, so closing the focused tab used to
    // drop focus to <body>. Land it on the file now shown in the editor: the
    // predictable successor for both pointer and keyboard closes.
    var tabs = $(MODAL_ID + "-file-tabs");
    var activeTab = tabs && tabs.querySelector('[data-file-id="' + state.activeFileId + '"]');
    if (activeTab && typeof activeTab.focus === "function") activeTab.focus();
    // Name the closed file in the same polite region used by reorder/rename;
    // one write per close, deduped by announceReorder, never a second region.
    if (closedName) announceReorder('Closed ' + closedName);
  }


  return {
    currentActiveFile,
    flushActiveFileContent,
    renderFileTabs,
    renameFile,
    reorderFiles,
    switchActiveFile,
    addNewFile,
    openFileFromDiskAction,
    utf8ToBase64,
    insertFileIntoProject,
    saveToStash,
    openFromStash,
    openStashPicker,
    closeStashPicker,
    fetchStashFile,
    deleteFile,
  };
}
