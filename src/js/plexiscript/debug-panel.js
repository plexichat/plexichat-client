// Extracted verbatim from plexiscript.js (lines 1356-1700)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, getCursorPosition as getCursorPositionModule } from "../plexiscript/editor.js";
import { isRunnableInBrowser } from "../plexiscript/runtime.js";
import { instrumentForDebug, buildDebugWorkerSource, supportsPausing } from "../plexiscript/debugger.js";
import { evaluateWatchExpression, formatWatchValue } from "../plexiscript/watch.js";
import { syncBreakpointCount } from "./breakpoint-count-aria.js";

export function createDebugPanel(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function appendTerminalLine(...a) { return ctx.appendTerminalLine(...a); }
  function clearTerminal(...a) { return ctx.clearTerminal(...a); }
  function syncTerminalDisclosure(...a) { return ctx.syncTerminalDisclosure(...a); }

  // ---- Debugger ----------------------------------------------------------

  function toggleBreakpointAtCursor() {
    if (!state.editor) return;
    var pos = getCursorPositionModule();
    var line = (pos && pos.line != null ? pos.line : 0) + 1;
    var idx = state.breakpoints.indexOf(line);
    var added = idx === -1;
    if (added) state.breakpoints.push(line);
    else state.breakpoints.splice(idx, 1);
    renderBreakpointMarks();
    if (typeof window.showToast === "function") {
      window.showToast(added ? "Breakpoint set at line " + line : "Breakpoint cleared at line " + line, "info");
    }
  }

  function renderBreakpointMarks() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var chip = statusEl.querySelector(".breakpoint-chip");
    if (state.breakpoints.length) {
      if (!chip) {
        chip = document.createElement("span");
        chip.className = "breakpoint-chip";
        statusEl.appendChild(chip);
      }
      syncBreakpointCount(chip, state.breakpoints.length);
    } else if (chip) {
      chip.remove();
    }
  }

  function runDebug() {
    if (state.debugRunning) return;
    if (!state.editor) return;
    if (!isRunnableInBrowser(state.language)) {
      if (typeof window.showToast === "function") {
        window.showToast("Debugging supports JavaScript, TypeScript, and JSON only.", "warning");
      }
      return;
    }
    if (typeof Worker === "undefined") {
      if (typeof window.showToast === "function") window.showToast("Web Workers are unavailable in this environment.", "error");
      return;
    }
    var source = getContentModule();
    var prepared = instrumentForDebug(source);
    var instrumented = prepared.instrumented;
    var worker;
    try {
      var blob = new Blob([buildDebugWorkerSource()], { type: "application/javascript" });
      var url = URL.createObjectURL(blob);
      worker = new Worker(url);
      URL.revokeObjectURL(url);
    } catch (e) {
      if (typeof window.showToast === "function") window.showToast("Could not start debug worker: " + (e && e.message), "error");
      return;
    }
    var sab = null;
    var ctrl = null;
    if (supportsPausing()) {
      try {
        // Control block: [0] paused flag, [1] step mode, [2] step depth.
        sab = new SharedArrayBuffer(12);
        ctrl = new Int32Array(sab);
        Atomics.store(ctrl, 0, 0);
        Atomics.store(ctrl, 1, 0);
        Atomics.store(ctrl, 2, 0);
      } catch {
        sab = null;
        ctrl = null;
      }
    }
    state.debugWorker = worker;
    state.debugSAB = ctrl;
    state.debugState = { paused: false, line: 0, depth: 0, mode: 0, stack: [], vars: {} };
    state.debugRunning = true;
    state.debugSource = source;
    state.debugDepths = prepared.depths;
    // Debug runs reveal the same terminal region; paint the disclosure state
    // through the shared path so the toolbar trigger stays announced correctly.
    syncTerminalDisclosure(true);
    clearTerminal();
    appendTerminalLine("$ debug " + state.filename, "cmd");
    openDebugOverlay();
    worker.onmessage = function (ev) {
      var data = ev && ev.data ? ev.data : {};
      if (data.type === "line") {
        if (state.debugState) state.debugState.line = Number(data.message) || 0;
      } else if (data.type === "paused") {
        if (state.debugState) {
          state.debugState.paused = true;
          state.debugState.line = Number(data.message) || 0;
          state.debugState.depth = data.depth != null ? data.depth : state.debugState.depth;
          state.debugState.stack = Array.isArray(data.stack) ? data.stack : [];
          state.debugState.vars = data.vars || {};
        }
        appendTerminalLine("Paused at line " + data.message, "warn");
        updateDebugOverlay();
      } else if (data.type === "log") {
        appendTerminalLine(data.message || "", "log");
      } else if (data.type === "error") {
        appendTerminalLine(data.message || "", "error");
      } else if (data.type === "done") {
        if (state.debugState) state.debugState.paused = false;
        appendTerminalLine("$ exit", "cmd");
        cleanupDebugWorker();
      }
    };
    worker.onerror = function (ev) {
      appendTerminalLine("Debugger error: " + (ev && ev.message ? ev.message : "unknown"), "error");
      cleanupDebugWorker();
    };
    worker.postMessage({ sab: sab, instrumented: instrumented, breakpoints: state.breakpoints });
    updateDebugOverlay();
  }

  function signalDebugResume(mode, depth) {
    if (!state.debugSAB) return;
    try {
      Atomics.store(state.debugSAB, 1, mode);
      Atomics.store(state.debugSAB, 2, depth);
      Atomics.store(state.debugSAB, 0, 0);
      Atomics.notify(state.debugSAB, 0);
    } catch {
      // Pausing may be unsupported (no cross-origin isolation); ignore.
    }
  }

  function resumeDebug() {
    if (!state.debugSAB || !state.debugState || !state.debugState.paused) return;
    signalDebugResume(0, 0);
    state.debugState.paused = false;
    state.debugState.mode = 0;
    appendTerminalLine("Resumed", "cmd");
    updateDebugOverlay();
  }

  function stepDebug(mode) {
    if (!state.debugSAB || !state.debugState || !state.debugState.paused) return;
    var depth = state.debugState.depth != null ? state.debugState.depth : 0;
    signalDebugResume(mode, depth);
    state.debugState.paused = false;
    state.debugState.mode = mode;
    appendTerminalLine(mode === 1 ? "Step into" : mode === 2 ? "Step over" : "Step out", "cmd");
    updateDebugOverlay();
  }

  function stepIntoDebug() { stepDebug(1); }
  function stepOverDebug() { stepDebug(2); }
  function stepOutDebug() { stepDebug(3); }

  function stopDebug() {
    if (state.debugSAB && state.debugState && state.debugState.paused) {
      try {
        Atomics.store(state.debugSAB, 0, 0);
        Atomics.notify(state.debugSAB, 0);
      } catch {}
    }
    if (state.debugWorker) {
      try { state.debugWorker.terminate(); } catch {}
    }
    appendTerminalLine("Debugger stopped", "cmd");
    cleanupDebugWorker();
  }

  function cleanupDebugWorker() {
    if (state.debugWorker) {
      try { state.debugWorker.terminate(); } catch {}
    }
    state.debugWorker = null;
    state.debugSAB = null;
    state.debugState = null;
    state.debugRunning = false;
    state.debugSource = null;
    state.debugDepths = null;
    closeDebugOverlay();
  }

  function openDebugOverlay() {
    closeDebugOverlay();
    var panel = document.createElement("div");
    panel.className = "plexiscript-overlay plexiscript-debug-overlay";
    panel.id = "plexiscript-debug-overlay";

    var header = document.createElement("div");
    header.className = "plexiscript-debug-header";
    var title = document.createElement("strong");
    title.setAttribute("role", "heading");
    title.setAttribute("aria-level", "2");
    title.textContent = "Debugging";
    header.appendChild(title);
    panel.appendChild(header);

    var controls = document.createElement("div");
    controls.className = "plexiscript-debug-controls";
    function addControl(label, cls, handler) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm " + cls;
      b.textContent = label;
      b.addEventListener("click", handler);
      controls.appendChild(b);
      return b;
    }
    addControl("Step into", "btn-secondary plexiscript-debug-step", stepIntoDebug);
    addControl("Step over", "btn-secondary plexiscript-debug-step", stepOverDebug);
    addControl("Step out", "btn-secondary plexiscript-debug-step", stepOutDebug);
    addControl("Resume", "btn-primary plexiscript-debug-resume", resumeDebug);
    addControl("Stop", "btn-secondary", stopDebug);
    panel.appendChild(controls);

    var grid = document.createElement("div");
    grid.className = "plexiscript-debug-grid";
    grid.innerHTML =
      '<div class="plexiscript-debug-col"><h4>Breakpoints</h4><div class="plexiscript-debug-bps" tabindex="0" role="region" aria-label="Breakpoints"></div></div>' +
      '<div class="plexiscript-debug-col"><h4>Call stack</h4><div class="plexiscript-debug-stack" tabindex="0" role="region" aria-label="Call stack"></div></div>' +
      '<div class="plexiscript-debug-col"><h4>Locals</h4><div class="plexiscript-debug-vars" tabindex="0" role="region" aria-label="Locals"></div></div>' +
      '<div class="plexiscript-debug-col plexiscript-debug-watch-col"><h4>Watch</h4><div class="plexiscript-debug-watch"></div>' +
        '<div class="plexiscript-debug-watch-add"><input type="text" class="plexiscript-debug-watch-input" aria-label="Watch expression" placeholder="expression" />' +
        '<button type="button" class="btn btn-sm btn-secondary plexiscript-debug-watch-btn">Add</button></div></div>' +
      '<div class="plexiscript-debug-col plexiscript-debug-source"><h4>Source</h4><pre class="plexiscript-debug-code" tabindex="0" role="region" aria-label="Debug source"></pre></div>';
    panel.appendChild(grid);

    document.body.appendChild(panel);

    // The Debug button in the PlexiScript toolbar opens this overlay through
    // runDebug(), but focus stayed on that trigger: keyboard users could not
    // reach the Step/Resume/Stop controls or the watch-expression field, nor
    // dismiss the overlay, without a long Tab tour of the editor. Land focus
    // on the first control as soon as the overlay opens.
    panel.querySelector('button')?.focus?.();

    updateDebugOverlay();
  }

  function renderDebugBreakpoints(panel) {
    var box = panel.querySelector(".plexiscript-debug-bps");
    if (!box) return;
    var bps = (state.breakpoints || []).slice().sort(function (a, b) { return a - b; });
    // updateDebugOverlay() re-runs on every debugger step/resume/pause and on
    // worker start, even when the breakpoint set is unchanged. The strip is a
    // pure function of the sorted breakpoints, so skip tearing it down on
    // those unrelated debug events. Keep the key on the host so a rebuilt
    // overlay cannot reuse it; an externally cleared strip forces a rebuild.
    var key = JSON.stringify(bps);
    if (key === box._breakpointRenderKey && box.firstChild) return;
    box._breakpointRenderKey = key;
    box.innerHTML = "";
    if (!bps.length) {
      box.textContent = "None";
      return;
    }
    bps.forEach(function (line) {
      var item = document.createElement("div");
      item.className = "plexiscript-debug-bp";
      var label = document.createElement("span");
      label.textContent = "line " + line;
      var x = document.createElement("button");
      x.type = "button";
      x.className = "plexiscript-debug-bp-x";
      x.textContent = "×";
      x.title = "Remove breakpoint";
      x.addEventListener("click", function () {
        var idx = state.breakpoints.indexOf(line);
        if (idx !== -1) state.breakpoints.splice(idx, 1);
        renderBreakpointMarks();
        updateDebugOverlay();
      });
      item.appendChild(label);
      item.appendChild(x);
      box.appendChild(item);
    });
  }

  function renderDebugStack(panel) {
    var box = panel.querySelector(".plexiscript-debug-stack");
    if (!box) return;
    var stack = state.debugState && state.debugState.stack ? state.debugState.stack : [];
    // updateDebugOverlay() re-runs on every debugger step/resume/pause and on
    // breakpoint changes, even when the call stack is unchanged. The strip is
    // a pure function of the reversed frames (and the paused empty-state
    // label), so skip teardown/rebuild on those unrelated syncs. Keep the key
    // on the host so a rebuilt overlay cannot reuse it; force a rebuild if the
    // strip was externally cleared.
    var frames = stack.slice().reverse().map(function (f) {
      return (f.name || "(anonymous)") + "() : line " + f.line;
    });
    var key = JSON.stringify({ frames: frames, paused: !!(state.debugState && state.debugState.paused) });
    if (key === box._stackRenderKey && box.firstChild) return;
    box._stackRenderKey = key;
    box.innerHTML = "";
    if (!frames.length) {
      box.textContent = state.debugState && state.debugState.paused ? "(top level)" : "";
      return;
    }
    frames.forEach(function (label) {
      var item = document.createElement("div");
      item.className = "plexiscript-debug-frame";
      item.textContent = label;
      box.appendChild(item);
    });
  }

  function toggleBreakpointAtLine(line) {
    line = Number(line);
    if (!Number.isFinite(line) || line < 1) return;
    var idx = state.breakpoints.indexOf(line);
    if (idx === -1) state.breakpoints.push(line);
    else state.breakpoints.splice(idx, 1);
    renderBreakpointMarks();
    renderGutterBreakpoints();
    updateDebugOverlay();
  }

  function renderGutterBreakpoints() {
    var gutters = document.querySelectorAll(".cm-lineNumbers .cm-gutterElement");
    gutters.forEach(function (el) {
      var n = Number(el.textContent);
      el.classList.toggle("plexiscript-breakpoint", Number.isFinite(n) && state.breakpoints.indexOf(n) !== -1);
    });
  }

  function renderDebugWatch(panel) {
    var box = panel.querySelector(".plexiscript-debug-watch");
    if (!box) return;
    var watches = Array.isArray(state.watchExpressions) ? state.watchExpressions : [];
    var vars = state.debugState && state.debugState.vars ? state.debugState.vars : {};
    // The signature covers every value the strip paints. updateDebugOverlay()
    // re-runs on each debugger step/resume/pause and on breakpoint changes,
    // even when neither the expressions nor their displayed values changed;
    // skip the teardown/rebuild on those unrelated syncs. Keep the key on the
    // host so a rebuilt overlay cannot reuse it, and force a rebuild if the
    // strip was externally cleared.
    var results = watches.map(function (expr) {
      var result = evaluateWatchExpression(expr, vars);
      return { expr: expr, display: result.ok ? formatWatchValue(result.value) : result.error };
    });
    var key = JSON.stringify(results);
    if (key === box._watchRenderKey && box.firstChild) return;
    box._watchRenderKey = key;
    box.innerHTML = "";
    if (!results.length) { box.textContent = "(no watches — add one below)"; return; }
    results.forEach(function (result, i) {
      var row = document.createElement("div");
      row.className = "plexiscript-debug-watch-row";
      var label = document.createElement("span");
      label.className = "plexiscript-debug-watch-expr";
      label.textContent = result.expr;
      var value = document.createElement("span");
      value.className = "plexiscript-debug-watch-value";
      value.textContent = result.display;
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "plexiscript-debug-bp-x";
      remove.textContent = "\u00d7";
      remove.title = "Remove watch";
      remove.addEventListener("click", function () { state.watchExpressions.splice(i, 1); updateDebugOverlay(); });
      row.appendChild(label);
      row.appendChild(value);
      row.appendChild(remove);
      box.appendChild(row);
    });
  }

  function addWatchExpression(expr) {
    var text = String(expr == null ? "" : expr).trim();
    if (!text) return;
    if (!Array.isArray(state.watchExpressions)) state.watchExpressions = [];
    if (state.watchExpressions.indexOf(text) !== -1) return;
    state.watchExpressions.push(text);
    updateDebugOverlay();
  }

  function renderDebugVars(panel) {
    var box = panel.querySelector(".plexiscript-debug-vars");
    if (!box) return;
    var vars = state.debugState && state.debugState.vars ? state.debugState.vars : {};
    // updateDebugOverlay() re-runs on every debugger step/resume/pause and on
    // breakpoint changes, even when the observed locals are unchanged. The
    // strip is a pure function of the locals (and the paused empty-state
    // label), so skip teardown/rebuild on those unrelated syncs. Keep the key
    // on the host so a rebuilt overlay cannot reuse it; force a rebuild if the
    // strip was externally cleared.
    var keys = Object.keys(vars);
    var key = JSON.stringify({
      vars: keys.map(function (k) { return [k, String(vars[k])]; }),
      paused: !!(state.debugState && state.debugState.paused),
    });
    if (key === box._varsRenderKey && box.firstChild) return;
    box._varsRenderKey = key;
    box.innerHTML = "";
    if (!keys.length) {
      box.textContent = state.debugState && state.debugState.paused ? "(no locals observed)" : "";
      return;
    }
    keys.forEach(function (k) {
      var item = document.createElement("div");
      item.className = "plexiscript-debug-var";
      var name = document.createElement("span");
      name.className = "plexiscript-debug-var-name";
      name.textContent = k;
      var val = document.createElement("span");
      val.className = "plexiscript-debug-var-val";
      val.textContent = vars[k];
      item.appendChild(name);
      item.appendChild(val);
      box.appendChild(item);
    });
  }

  function renderDebugSource(panel) {
    var pre = panel.querySelector(".plexiscript-debug-code");
    if (!pre) return;
    var line = state.debugState && state.debugState.line;
    var src = state.debugSource;
    if (line == null || !src) {
      pre.textContent = "";
      return;
    }
    var lines = src.split("\n");
    var start = Math.max(1, line - 4);
    var end = Math.min(lines.length, line + 4);
    var out = [];
    for (var i = start; i <= end; i++) {
      out.push((i === line ? "▶ " : "  ") + String(i).padStart(3, " ") + " | " + (lines[i - 1] || ""));
    }
    pre.textContent = out.join("\n");
  }

  function updateDebugOverlay() {
    var panel = document.getElementById("plexiscript-debug-overlay");
    if (!panel) return;
    var strong = panel.querySelector(".plexiscript-debug-header strong");
    if (strong) {
      if (state.debugState && state.debugState.paused) {
        strong.textContent = "Paused at line " + state.debugState.line;
        panel.classList.add("is-paused");
      } else if (state.debugRunning) {
        strong.textContent = "Debugging…";
        panel.classList.remove("is-paused");
      } else {
        strong.textContent = "Debugging";
      }
    }
    var canStep = !!(state.debugSAB && state.debugState && state.debugState.paused);
    var resumeBtn = panel.querySelector(".plexiscript-debug-resume");
    if (resumeBtn) resumeBtn.disabled = !canStep;
    var stepBtns = panel.querySelectorAll(".plexiscript-debug-step");
    stepBtns.forEach(function (b) { b.disabled = !canStep; });
    renderDebugBreakpoints(panel);
    renderDebugStack(panel);
    renderDebugVars(panel);
    renderDebugWatch(panel);
    renderDebugSource(panel);
    renderGutterBreakpoints();
  }

  function closeDebugOverlay() {
    var panel = document.getElementById("plexiscript-debug-overlay");
    if (panel) panel.remove();
  }


  return {
    toggleBreakpointAtCursor,
    toggleBreakpointAtLine,
    renderGutterBreakpoints,
    renderBreakpointMarks,
    addWatchExpression,
    renderDebugWatch,
    runDebug,
    signalDebugResume,
    resumeDebug,
    stepDebug,
    stepIntoDebug,
    stepOverDebug,
    stepOutDebug,
    stopDebug,
    cleanupDebugWorker,
    openDebugOverlay,
    renderDebugBreakpoints,
    renderDebugStack,
    renderDebugVars,
    renderDebugSource,
    updateDebugOverlay,
    closeDebugOverlay,
  };
}
