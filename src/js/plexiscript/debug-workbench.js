// Debug workbench UI: gutter breakpoints, step controls, watch expressions and
// a clickable call stack, assembled from the DOM-free helpers in this folder.
import { toggleBreakpoint, breakpointSummary, gutterRows, lineFromGutterOffset, normalizeLine } from './breakpoints.js';
import { framesForDisplay, formatFrame, selectFrame, canStep, stepLabel, STEP_MODE, applyStep } from './callstack.js';
import { evaluateWatchList, addWatch, removeWatch } from './watch-expr.js';

/**
 * Keyboard affordances for the PlexiScript breakpoint-gutter rows.
 *
 * The gutter overlay is a clickable <div>: pointer users hit a line to toggle
 * its breakpoint, but the rows had no tab stop, button role or key handler, so
 * keyboard and screen-reader users could not set breakpoints at all. These
 * DOM-light helpers give each row button semantics, the Enter/Space activation
 * predicate shared with the pointer path's state writer, and focus restoration
 * after a toggle repaints the gutter.
 */
export function breakpointGutterKeyActivates(key) {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

export function labelBreakpointGutterLine(cell, line, hasBreakpoint) {
  var attrs = {
    role: 'button',
    tabindex: '0',
    'aria-label': 'Toggle breakpoint on line ' + line,
    'aria-pressed': hasBreakpoint ? 'true' : 'false',
  };
  if (cell && typeof cell.setAttribute === 'function') {
    Object.keys(attrs).forEach(function (name) { cell.setAttribute(name, attrs[name]); });
  }
  return attrs;
}

export function restoreBreakpointGutterFocus(gutter, line) {
  if (!gutter || typeof gutter.querySelector !== 'function' || line == null) return null;
  var cell = gutter.querySelector('.plexiscript-debug-gutter-line[data-line="' + String(line) + '"]');
  if (cell && typeof cell.focus === 'function') {
    cell.focus();
    return cell;
  }
  return null;
}

export function createDebugWorkbench(ctx) {
  var MODAL_ID = ctx.MODAL_ID;
  var state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function updateDebugOverlay(...a) { return ctx.updateDebugOverlay(...a); }
  function appendTerminalLine(...a) { return ctx.appendTerminalLine(...a); }

  var panel = null;
  var gutterEl = null;

  function ensureState() {
    if (!Array.isArray(state.breakpoints)) state.breakpoints = [];
    if (!Array.isArray(state.watchExpressions)) state.watchExpressions = [];
  }

  function currentLine() {
    var ds = state.debugState;
    return ds && ds.line != null ? ds.line : null;
  }

  function documentLineCount() {
    if (!state.editor || !state.editor.view) return 0;
    try { return state.editor.view.state.doc.lines; } catch { return 0; }
  }

  /** Toggle a breakpoint on a 1-based line and repaint the gutter/panel. */
  function toggleLine(line) {
    ensureState();
    var n = normalizeLine(line);
    if (n === null) return false;
    var result = toggleBreakpoint(state.breakpoints, n);
    state.breakpoints = result.lines;
    render();
    if (typeof window.showToast === 'function') {
      window.showToast((result.added ? 'Set' : 'Cleared') + ' breakpoint at line ' + n, 'info');
    }
    return result.added;
  }

  /** Send a resume/step command to the worker via the existing SAB signal. */
  function step(mode) {
    var ds = state.debugState;
    if (!canStep(ds)) return false;
    var applied = applyStep(ds, mode);
    if (!applied) return false;
    if (typeof ctx.signalDebugResume === 'function') {
      ctx.signalDebugResume(applied.mode, applied.depth);
    }
    ds.paused = false;
    ds.mode = applied.mode;
    appendTerminalLine(applied.log, 'cmd');
    render();
    updateDebugOverlay();
    return true;
  }

  function addWatchExpression(expr) {
    ensureState();
    var text = String(expr == null ? '' : expr).trim();
    if (!text) return false;
    var next = addWatch(state.watchExpressions, text);
    var changed = next.length !== state.watchExpressions.length;
    state.watchExpressions = next;
    render();
    return changed;
  }

  function removeWatchExpression(expr) {
    ensureState();
    state.watchExpressions = removeWatch(state.watchExpressions, expr);
    render();
  }

  /** Render the workbench (idempotent: reuses existing DOM). */
  function render() {
    if (!panel) return;
    ensureState();

    var header = panel.querySelector('.ps-wb-summary');
    if (header) header.textContent = breakpointSummary(state.breakpoints);

    renderGutter();
    renderStepControls();
    renderWatch();
    renderStack();
  }

  function renderGutter() {
    var container = $(MODAL_ID + '-container');
    if (!container) return;
    if (!gutterEl || !gutterEl.isConnected) {
      gutterEl = document.createElement('div');
      gutterEl.className = 'plexiscript-debug-gutter';
      gutterEl.setAttribute('aria-label', 'Breakpoint gutter');
      gutterEl.addEventListener('click', function (e) {
        if (e.target.closest('.plexiscript-debug-gutter-toggle')) return;
        var rect = gutterEl.getBoundingClientRect();
        var scrollEl = state.editor && state.editor.scrollDOM;
        var offsetY = e.clientY - rect.top + (scrollEl ? scrollEl.scrollTop : 0);
        toggleLine(lineFromGutterOffset(offsetY, 20, 8));
      });
      container.appendChild(gutterEl);
    }
    // toggleLine() repaints the gutter. A keyboard activation would otherwise
    // drop focus to <body> when the focused row is replaced, so remember its
    // line before the rebuild and hand focus back to the same row afterwards.
    var focusedLine = null;
    if (gutterEl && document.activeElement &&
        document.activeElement.classList &&
        document.activeElement.classList.contains('plexiscript-debug-gutter-line')) {
      focusedLine = document.activeElement.getAttribute('data-line');
    }
    var rows = gutterRows(documentLineCount(), state.breakpoints, currentLine());
    gutterEl.innerHTML = '';
    rows.forEach(function (row) {
      var cell = document.createElement('div');
      cell.className = 'plexiscript-debug-gutter-line' +
        (row.breakpoint ? ' has-breakpoint' : '') +
        (row.current ? ' is-current' : '');
      cell.setAttribute('data-line', String(row.line));
      cell.textContent = row.glyph;
      labelBreakpointGutterLine(cell, row.line, row.breakpoint);
      // One state writer for both paths: pointer clicks resolve the line from
      // the click offset in the container handler above; Enter/Space on the
      // focused row writes the row's own line through the same toggleLine().
      cell.addEventListener('keydown', function (event) {
        if (!breakpointGutterKeyActivates(event.key)) return;
        event.preventDefault();
        toggleLine(row.line);
      });
      gutterEl.appendChild(cell);
    });
    if (focusedLine !== null) restoreBreakpointGutterFocus(gutterEl, focusedLine);
  }

  function renderStepControls() {
    var row = panel.querySelector('.ps-wb-step-controls');
    if (!row) return;
    var enabled = canStep(state.debugState);
    var modes = [
      { mode: STEP_MODE.INTO, cls: 'ps-wb-step-into' },
      { mode: STEP_MODE.OVER, cls: 'ps-wb-step-over' },
      { mode: STEP_MODE.OUT, cls: 'ps-wb-step-out' },
      { mode: STEP_MODE.RESUME, cls: 'ps-wb-step-resume' },
    ];
    var existing = row.querySelectorAll('button');
    if (existing.length !== modes.length) {
      row.innerHTML = '';
      modes.forEach(function (m) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm ' + m.cls;
        btn.textContent = stepLabel(m.mode);
        btn.addEventListener('click', function () { step(m.mode); });
        row.appendChild(btn);
      });
    }
    row.querySelectorAll('button').forEach(function (btn) { btn.disabled = !enabled; });
  }

  function renderWatch() {
    var list = panel.querySelector('.ps-wb-watch-list');
    if (!list) return;
    var vars = state.debugState && state.debugState.vars ? state.debugState.vars : {};
    var results = evaluateWatchList(state.watchExpressions, vars);
    // render() re-runs on every debugger step/resume and on watch edits, even
    // when neither the expressions nor their displayed values changed. The
    // strip is a pure function of those results, so skip teardown/rebuild on
    // unrelated syncs. Keep the key on the host so a rebuilt workbench cannot
    // reuse it; force a rebuild if the strip was externally cleared.
    var resultsKey = JSON.stringify(results.map(function (r) {
      return [r.expr, r.display, !!r.ok];
    }));
    if (resultsKey === list._watchRenderKey && list.firstChild) return;
    list._watchRenderKey = resultsKey;
    list.innerHTML = '';
    if (!results.length) {
      var empty = document.createElement('div');
      empty.className = 'ps-wb-empty';
      empty.textContent = 'No watch expressions';
      list.appendChild(empty);
      return;
    }
    results.forEach(function (result) {
      var row = document.createElement('div');
      row.className = 'ps-wb-watch-row' + (result.ok ? '' : ' has-error');
      var expr = document.createElement('span');
      expr.className = 'ps-wb-watch-expr';
      expr.textContent = result.expr;
      var value = document.createElement('span');
      value.className = 'ps-wb-watch-value';
      value.textContent = result.display;
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'ps-wb-watch-remove';
      remove.setAttribute('aria-label', 'Remove watch ' + result.expr);
      remove.textContent = '\u00d7';
      remove.addEventListener('click', function () { removeWatchExpression(result.expr); });
      row.appendChild(expr);
      row.appendChild(value);
      row.appendChild(remove);
      list.appendChild(row);
    });
  }

  function renderStack() {
    var list = panel.querySelector('.ps-wb-stack-list');
    if (!list) return;
    var frames = framesForDisplay(state.debugState && state.debugState.stack);
    // render() re-runs on every debugger step/resume and on watch edits, even
    // when the call stack is unchanged. The strip is a pure function of the
    // visible frame labels and the paused empty-state label, so skip the
    // teardown/rebuild on those unrelated syncs. Keep the key on the host so a
    // rebuilt workbench cannot reuse it; force a rebuild if the strip was
    // externally cleared.
    var labels = frames.map(function (frame) { return formatFrame(frame); });
    // Only the empty-state label depends on `paused`; with frames mounted a
    // step/resume cannot change anything the strip paints, so do not key on it.
    var emptyLabel = frames.length ? '' : (state.debugState && state.debugState.paused ? '(top level)' : '');
    var key = JSON.stringify({ frames: labels, empty: emptyLabel });
    if (key === list._stackRenderKey && list.firstChild) return;
    list._stackRenderKey = key;
    list.innerHTML = '';
    if (!frames.length) {
      var empty = document.createElement('div');
      empty.className = 'ps-wb-empty';
      empty.textContent = emptyLabel;
      list.appendChild(empty);
      return;
    }
    frames.forEach(function (frame, index) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ps-wb-frame';
      btn.textContent = labels[index];
      btn.addEventListener('click', function () {
        var picked = selectFrame(state.debugState && state.debugState.stack, index);
        if (picked.line != null && state.editor && state.editor.setCursorPosition) {
          state.editor.setCursorPosition(picked.line, 1);
        }
      });
      list.appendChild(btn);
    });
  }

  /** Open (or focus) the debug workbench panel. */
  function open() {
    close();
    ensureState();
    panel = document.createElement('div');
    panel.className = 'plexiscript-overlay plexiscript-debug-workbench';
    panel.id = 'plexiscript-debug-workbench';
    panel.innerHTML =
      '<div class="plexiscript-overlay-head">' +
        '<strong role="heading" aria-level="2">Debug workbench</strong>' +
        '<span class="ps-wb-summary"></span>' +
        '<button type="button" class="icon-btn ps-wb-close" aria-label="Close debug workbench">\u00d7</button>' +
      '</div>' +
      '<div class="ps-wb-step-controls"></div>' +
      '<div class="ps-wb-section"><h4>Watch</h4>' +
        '<form class="ps-wb-watch-form">' +
          '<input type="text" class="ps-wb-watch-input" placeholder="Expression (e.g. user.age)" aria-label="Watch expression" />' +
          '<button type="submit" class="btn btn-sm btn-secondary">Add</button>' +
        '</form>' +
        '<div class="ps-wb-watch-list"></div>' +
      '</div>' +
      '<div class="ps-wb-section"><h4>Call stack</h4><div class="ps-wb-stack-list"></div></div>';
    document.body.appendChild(panel);

    panel.querySelector('.ps-wb-close').addEventListener('click', close);
    panel.querySelector('.ps-wb-watch-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = panel.querySelector('.ps-wb-watch-input');
      if (addWatchExpression(input.value)) input.value = '';
    });
    render();
  }

  function close() {
    if (panel) panel.remove();
    panel = null;
    if (gutterEl && gutterEl.parentNode) gutterEl.parentNode.removeChild(gutterEl);
    gutterEl = null;
  }

  function destroy() {
    close();
    if (Array.isArray(state.watchExpressions)) state.watchExpressions = [];
  }

  return {
    open,
    close,
    render,
    toggleLine,
    step,
    addWatchExpression,
    removeWatchExpression,
    destroy,
  };
}

export default { createDebugWorkbench };
