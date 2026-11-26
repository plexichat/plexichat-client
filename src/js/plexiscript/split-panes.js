/**
 * Pure state + geometry for the PlexiScript split editor view.
 *
 * DOM-free so pane lifecycle (open/close/focus/swap) and the two-pane scroll
 * synchronisation maths can be unit tested without a browser. The UI layer
 * (`split-view-ui.js`) owns the actual CodeMirror instances and the DOM.
 */

export var MAX_PANES = 2;

/** Build the initial single-pane state. */
export function initialSplitState(fileId, label) {
  return {
    panes: [{ id: 'pane-1', fileId: fileId || null, label: label || 'untitled' }],
    activeId: 'pane-1',
    seq: 1,
    scrollSync: true,
  };
}

/** True while another pane can still be opened. */
export function canAddPane(state) {
  return (state && state.panes ? state.panes.length : 0) < MAX_PANES;
}

/** True while closing a pane would leave at least one pane behind. */
export function canClosePane(state) {
  return (state && state.panes ? state.panes.length : 1) > 1;
}

function nextPaneId(state) {
  var seq = Math.max(Number(state && state.seq) || 1, 1);
  return 'pane-' + (seq + 1);
}

/**
 * Open a second pane (no-op when already full). Returns a new state object; the
 * newly opened pane becomes active so it receives keyboard focus immediately.
 */
export function addPane(state, fileId, label) {
  if (!canAddPane(state)) return state;
  var id = nextPaneId(state);
  var pane = { id: id, fileId: fileId || null, label: label || 'untitled' };
  return {
    panes: state.panes.concat([pane]),
    activeId: id,
    seq: (Number(state.seq) || 1) + 1,
    scrollSync: state.scrollSync !== false,
  };
}

/**
 * Close a pane. The last remaining pane is never removed (callers disable the
 * close button instead) — closing it simply returns the same state. When the
 * active pane closes, focus falls to its nearest neighbour (left first).
 * @returns {{state:Object, closed:boolean, removedId:string|null, focusId:string}}
 */
export function closePane(state, id) {
  if (!canClosePane(state)) {
    return { state: state, closed: false, removedId: null, focusId: state ? state.activeId : null };
  }
  var index = state.panes.findIndex(function (p) { return p.id === id; });
  if (index === -1) {
    return { state: state, closed: false, removedId: null, focusId: state.activeId };
  }
  var panes = state.panes.filter(function (p) { return p.id !== id; });
  var focusId = state.activeId;
  if (state.activeId === id) {
    var neighbour = panes[Math.min(index, panes.length - 1)];
    focusId = neighbour ? neighbour.id : panes[0].id;
  }
  return {
    state: {
      panes: panes,
      activeId: focusId,
      seq: state.seq,
      scrollSync: state.scrollSync !== false,
    },
    closed: true,
    removedId: id,
    focusId: focusId,
  };
}

/** Focus a pane by id (no-op when it is not present). */
export function setActivePane(state, id) {
  if (!state || !state.panes.some(function (p) { return p.id === id; })) return state;
  if (state.activeId === id) return state;
  return Object.assign({}, state, { activeId: id });
}

/** Swap the file assignment of the two panes (no-op with a single pane). */
export function swapPanes(state) {
  if (!state || state.panes.length !== MAX_PANES) return state;
  var a = state.panes[0];
  var b = state.panes[1];
  return Object.assign({}, state, {
    panes: [
      Object.assign({}, a, { fileId: b.fileId, label: b.label }),
      Object.assign({}, b, { fileId: a.fileId, label: a.label }),
    ],
  });
}

/** Change the file shown in a pane. */
export function setPaneFile(state, id, fileId, label) {
  if (!state) return state;
  return {
    panes: state.panes.map(function (p) {
      return p.id === id ? Object.assign({}, p, { fileId: fileId, label: label || p.label }) : p;
    }),
    activeId: state.activeId,
    seq: state.seq,
    scrollSync: state.scrollSync !== false,
  };
}

export function paneById(state, id) {
  if (!state) return null;
  return state.panes.find(function (p) { return p.id === id; }) || null;
}

export function activePane(state) {
  return paneById(state, state ? state.activeId : null);
}

/** Toggle the synchronized-scroll preference. */
export function setScrollSync(state, enabled) {
  return state ? Object.assign({}, state, { scrollSync: !!enabled }) : state;
}

/**
 * Id of the pane to focus when moving `direction` (-1 previous / +1 next) from
 * `id`. Wraps around so focus always lands on an open pane.
 */
export function neighborPaneId(state, id, direction) {
  if (!state || !state.panes.length) return null;
  var index = state.panes.findIndex(function (p) { return p.id === id; });
  if (index === -1) index = 0;
  var count = state.panes.length;
  var next = (index + (direction < 0 ? -1 : 1) + count) % count;
  return state.panes[next].id;
}

/** Number of panes currently open (clamped 1..MAX_PANES). */
export function paneCount(state) {
  var n = state && Array.isArray(state.panes) ? state.panes.length : 0;
  return Math.max(1, Math.min(MAX_PANES, n));
}

/** Flex shorthand for a pane at `index` given `count` visible panes. */
export function paneFlex(index, count) {
  var n = Math.max(1, Math.min(MAX_PANES, Number(count) || 1));
  return n <= 1 ? '1 1 100%' : '1 1 50%';
}

/* ---- Scroll synchronisation -------------------------------------------- */

function finite(value, fallback) {
  var n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Normalise a scrollTop into a 0..1 ratio (0 when there is nothing to scroll). */
export function scrollRatio(scrollTop, scrollHeight, clientHeight) {
  var max = finite(scrollHeight, 0) - finite(clientHeight, 0);
  if (max <= 0) return 0;
  return Math.max(0, Math.min(1, finite(scrollTop, 0) / max));
}

/** Inverse of scrollRatio: map a 0..1 ratio back onto an absolute scrollTop. */
export function scrollTopFromRatio(ratio, scrollHeight, clientHeight) {
  var max = Math.max(0, finite(scrollHeight, 0) - finite(clientHeight, 0));
  return Math.max(0, Math.min(1, finite(ratio, 0))) * max;
}

/**
 * Given the scroll metrics of the pane the user scrolled (`source`) and those
 * of the pane to mirror (`target`), return the scrollTop to apply to the target.
 */
export function syncScrollTop(source, target) {
  var ratio = scrollRatio(
    source && source.scrollTop,
    source && source.scrollHeight,
    source && source.clientHeight
  );
  return scrollTopFromRatio(
    ratio,
    target && target.scrollHeight,
    target && target.clientHeight
  );
}

/**
 * Re-entrancy guard for bidirectional scroll mirroring. Returns true when an
 * incoming scroll event originated from the pane we are trying to update and
 * should be ignored (prevents an infinite scroll ping-pong).
 */
export function shouldIgnoreScrollEvent(sourcePaneId, lastDrivenPaneId) {
  return !!lastDrivenPaneId && sourcePaneId === lastDrivenPaneId;
}

export default {
  MAX_PANES,
  initialSplitState,
  canAddPane,
  canClosePane,
  addPane,
  closePane,
  setActivePane,
  swapPanes,
  setPaneFile,
  paneById,
  activePane,
  setScrollSync,
  neighborPaneId,
  paneCount,
  paneFlex,
  scrollRatio,
  scrollTopFromRatio,
  syncScrollTop,
  shouldIgnoreScrollEvent,
};
