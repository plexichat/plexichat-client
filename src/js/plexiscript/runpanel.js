// Extracted verbatim from plexiscript.js (lines 680-854)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, setContent as setContentModule, getCursorPosition as getCursorPositionModule, focus as focusModule, getSelectionOffset as getSelectionOffsetModule, setCursorOffset as setCursorOffsetModule, selectRanges as selectRangesModule } from "../plexiscript/editor.js";
import { runCodeSandboxed, isRunnableInBrowser } from "../plexiscript/runtime.js";
import { suggestCompletions, expandSnippet } from "../plexiscript/intellisense.js";
import { wordAt, hoverDocs, signatureHelp } from "../plexiscript/docs.js";
import { filterOutput, appendOutputEntry } from "../plexiscript/output-filter.js";
import { setTerminalExpanded } from "../plexiscript/terminal-expanded-aria.js";

export function createRunPanel(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function onLocalContentChange(...a) { return ctx.onLocalContentChange(...a); }

  // ---- Run / terminal / IntelliSense ------------------------------------

  function terminalOut() {
    return $(MODAL_ID + "-terminal-out");
  }

  function appendTerminalLine(text, kind) {
    // Keep the output buffer bounded: a sandboxed program that logs in a loop
    // can otherwise grow this array without limit and force a full DOM rebuild
    // on every line, exhausting memory and freezing the main thread.
    state.terminalEntries = appendOutputEntry(state.terminalEntries, text, kind);
    rerenderTerminal();
  }

  function rerenderTerminal() {
    var out = terminalOut();
    if (!out) return;
    out.innerHTML = "";
    var allEntries = state.terminalEntries || [];
    var entries = filterOutput(allEntries, state.terminalFilter || { level: "all", query: "" });
    // A cleared container used to stay empty when nothing survived the filter
    // (or before anything was run), leaving a blank terminal indistinguishable
    // from a broken panel. Build the message from this render's own slices so a
    // later filter change or an account/file switch cannot leave a stale note.
    if (!entries.length) {
      var empty = document.createElement("div");
      empty.className = "empty-state plexiscript-terminal-empty";
      empty.setAttribute("role", "status");
      empty.textContent = allEntries.length
        ? "No output matches the current filter."
        : "No output yet. Run your code to see results here.";
      out.appendChild(empty);
      return;
    }
    // Build the rows off-document and mount them with one insertion. Appending
    // each row straight to the attached terminal invalidated style/layout once
    // per row, so a full buffer (MAX_OUTPUT_ENTRIES = 300) cost 300 live DOM
    // mutations on every single new log line. The scroll write below still runs
    // after the batch is attached, so it keeps seeing the final height.
    var fragment = document.createDocumentFragment();
    entries.forEach(function (entry) {
      var line = document.createElement("div");
      line.className = "plexiscript-terminal-line" + (entry.kind ? " " + entry.kind : "");
      line.textContent = entry.text;
      fragment.appendChild(line);
    });
    out.appendChild(fragment);
    out.scrollTop = out.scrollHeight;
  }

  function setTerminalFilter(patch) {
    state.terminalFilter = Object.assign({ level: "all", query: "" }, state.terminalFilter || {}, patch || {});
    rerenderTerminal();
  }

  // Single paint path for the custom terminal disclosure. Both the toolbar
  // toggle and the run/debug reveal routes go through here so the trigger's
  // announced state can never drift from the region's visible state.
  function syncTerminalDisclosure(open) {
    var term = $(MODAL_ID + "-terminal");
    if (term) term.classList.toggle("hidden", !open);
    setTerminalExpanded($(MODAL_ID + "-terminal-toggle"), open, MODAL_ID + "-terminal");
  }

  function toggleTerminal() {
    var term = $(MODAL_ID + "-terminal");
    if (!term) return;
    syncTerminalDisclosure(term.classList.contains("hidden"));
  }

  function clearTerminal() {
    state.terminalEntries = [];
    rerenderTerminal();
  }

  function runCode() {
    if (!state.editor) return;
    var source = getContentModule();
    syncTerminalDisclosure(true);
    clearTerminal();
    if (!isRunnableInBrowser(state.language)) {
      appendTerminalLine("In-browser execution supports JavaScript, TypeScript, and JSON only. " + state.language + " cannot run in the sandbox.", "error");
      return;
    }
    appendTerminalLine("$ run " + state.filename, "cmd");
    runCodeSandboxed(source, {
      onEvent: function (ev) {
        if (!ev || ev.type === "done") return;
        appendTerminalLine(ev.message || "", ev.type === "error" || ev.type === "stderr" ? "error" : "log");
      },
    }).then(function () {
      appendTerminalLine("$ exit", "cmd");
    });
  }

  // Hover docs + signature help rendered over the IntelliSense popup.
  function closeHoverDocs() {
    var tip = document.getElementById("plexiscript-hover-docs");
    if (tip) tip.remove();
    if (state.hoverTimer) { clearTimeout(state.hoverTimer); state.hoverTimer = null; }
  }

  function renderHoverCard(title, body, x, y) {
    closeHoverDocs();
    var tip = document.createElement("div");
    tip.id = "plexiscript-hover-docs";
    tip.className = "plexiscript-hover-docs";
    var h = document.createElement("strong");
    h.textContent = title;
    var p = document.createElement("div");
    p.textContent = body;
    tip.appendChild(h);
    tip.appendChild(p);
    document.body.appendChild(tip);
    var pad = 14;
    tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - pad, x + pad) + "px";
    tip.style.top = Math.min(window.innerHeight - tip.offsetHeight - pad, y + pad) + "px";
  }

  function showHoverDocs(e) {
    var view = state.editor;
    if (!view || !view.posAtCoords || !e) return;
    var pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos == null) { closeHoverDocs(); return; }
    var content = getContentModule();
    var offset = pos;
    var found = wordAt(content, offset);
    if (!found) { closeHoverDocs(); return; }
    var doc = hoverDocs(state.language, found.word);
    if (!doc) { closeHoverDocs(); return; }
    renderHoverCard(doc.signature || found.word, doc.doc + (doc.example ? "\n" + doc.example : ""), e.clientX, e.clientY);
  }

  function showSignatureHelp() {
    var pos = getCursorPositionModule();
    var lines = getContentModule().split("\n");
    var lineText = lines[pos && pos.line != null ? pos.line : 0] || "";
    var col = pos && pos.ch != null ? pos.ch : lineText.length;
    var before = lineText.slice(0, col).replace(/\([^)]*$/, "").trim();
    var match = /([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(before);
    if (!match) return;
    var help = signatureHelp(state.language, match[1]);
    if (!help) return;
    var rect = state.editor.dom.getBoundingClientRect();
    renderHoverCard(help.label, help.parameters.join(", ") + "\n" + help.doc, rect.left + 20, rect.top + 40);
  }

  function showCompletions() {
    if (!state.editor || !state.editor.dom) return;
    var pos = getCursorPositionModule();
    var content = getContentModule();
    var lines = content.split("\n");
    var lineText = lines[pos && pos.line != null ? pos.line : 0] || "";
    var col = pos && pos.ch != null ? pos.ch : lineText.length;
    var before = lineText.slice(0, col);
    var match = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
    var prefix = match ? match[1] : "";
    var suggestions = suggestCompletions(state.language, prefix, 20);
    if (!suggestions.length) return;
    closeCompletions();
    var popup = document.createElement("div");
    popup.id = "plexiscript-completions";
    popup.className = "plexiscript-completions";
    suggestions.forEach(function (s) {
      var item = document.createElement("div");
      item.className = "plexiscript-completion-item";
      item.textContent = s.label;
      item.addEventListener("mousedown", function (e) {
        e.preventDefault();
        insertCompletion(prefix, s.insert || s.label);
      });
      popup.appendChild(item);
    });
    var rect = state.editor.dom.getBoundingClientRect();
    popup.style.left = rect.left + "px";
    popup.style.top = (rect.top + 20) + "px";
    document.body.appendChild(popup);
    setTimeout(function () {
      document.addEventListener("mousedown", onCompletionsOutside, true);
      document.addEventListener("keydown", onCompletionsKeydown, true);
    }, 0);
  }

  function insertCompletion(prefix, text) {
    closeCompletions();
    var content = getContentModule();
    var selFrom = getSelectionOffsetModule();
    var prefixStart = Math.max(0, selFrom - (prefix ? prefix.length : 0));
    var expanded = expandSnippet(text);
    var newContent = content.slice(0, prefixStart) + expanded.text + content.slice(selFrom);
    setContentModule(newContent);
    onLocalContentChange(newContent);

    // Activate tab-stop navigation. Stops are stored as absolute offsets and
    // shifted as the user types so Tab keeps landing on the right placeholder.
    state.activeSnippet = {
      stops: expanded.stops.map(function (s) {
        return {
          ranges: s.ranges.map(function (r) {
            return { from: prefixStart + r.start, to: prefixStart + r.end };
          }),
        };
      }),
      final: expanded.final != null ? prefixStart + expanded.final : null,
      current: 0,
    };
    if (state.activeSnippet.stops.length) {
      var first = state.activeSnippet.stops[0];
      selectRangesModule(first.ranges);
    } else if (state.activeSnippet.final != null) {
      setCursorOffsetModule(state.activeSnippet.final);
    } else {
      setCursorOffsetModule(prefixStart + expanded.text.length);
    }
    focusModule();
  }

  function adjustActiveSnippet(op) {
    var s = state.activeSnippet;
    if (!s) return;
    var delta = op.text.length - op.length;
    var editEnd = op.index + op.length;
    s.stops.forEach(function (st) {
      st.ranges.forEach(function (r) {
        if (r.from >= editEnd) {
          r.from += delta;
          r.to += delta;
        }
      });
    });
    if (s.final != null && s.final >= editEnd) s.final += delta;
  }

  function jumpToNextSnippetStop(backward) {
    var s = state.activeSnippet;
    if (!s) return false;
    s.current = backward ? Math.max(0, s.current - 1) : s.current + 1;
    if (s.current >= s.stops.length) {
      var finalPos = s.final != null ? s.final : (s.stops.length ? s.stops[s.stops.length - 1].ranges[0].to : 0);
      setCursorOffsetModule(finalPos);
      state.activeSnippet = null;
      return true;
    }
    var st = s.stops[s.current];
    selectRangesModule(st.ranges);
    return true;
  }

  function onCompletionsOutside(e) {
    var popup = document.getElementById("plexiscript-completions");
    if (popup && !popup.contains(e.target)) closeCompletions();
  }

  function onCompletionsKeydown(e) {
    if (e.key === "Escape") {
      closeCompletions();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      var popup = document.getElementById("plexiscript-completions");
      if (!popup) return;
      e.preventDefault();
      var items = popup.querySelectorAll(".plexiscript-completion-item");
      var active = popup.querySelector(".active");
      var idx = active ? Array.prototype.indexOf.call(items, active) : -1;
      var delta = e.key === "ArrowDown" ? 1 : -1;
      var next = (idx + delta + items.length) % items.length;
      items.forEach(function (it) { it.classList.remove("active"); });
      if (items[next]) items[next].classList.add("active");
    }
  }  function closeCompletions() {
    var popup = document.getElementById("plexiscript-completions");
    if (popup) popup.remove();
    document.removeEventListener("mousedown", onCompletionsOutside, true);
    document.removeEventListener("keydown", onCompletionsKeydown, true);
  }


  return {
    terminalOut,
    appendTerminalLine,
    rerenderTerminal,
    setTerminalFilter,
    toggleTerminal,
    syncTerminalDisclosure,
    clearTerminal,
    runCode,
    showCompletions,
    showHoverDocs,
    showSignatureHelp,
    closeHoverDocs,
    insertCompletion,
    adjustActiveSnippet,
    jumpToNextSnippetStop,
    onCompletionsOutside,
    onCompletionsKeydown,
  };
}
