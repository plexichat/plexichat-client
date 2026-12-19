// Revision history UI with a version browser: ops are grouped into reviewable
// revisions, each with a preview and (for saved snapshots) a restore action.
import {
  groupHistoryOps, summarizeVersion, snapshotSnippet, versionKey, labelOf,
  MAX_LABEL_LENGTH, MAX_HISTORY_LABELS,
} from './history-versions.js';
// A revision list formats one timestamp per row on every filter keystroke and
// one per op when a preview opens. `Date.prototype.toLocaleString()` builds a
// fresh Intl.DateTimeFormat on each call. Reuse the shared bounded formatter
// cache from ui/format.js instead: only the immutable formatter is cached, the
// date is still passed to .format() on every call, so no label can go stale and
// no caller-supplied value is ever retained as a cache key.
import { getDateTimeFormatter } from '../ui/format.js';

const HISTORY_TIME_FORMAT_KIND = 'plexiscribe-history';

/**
 * Write the text of the retained filter-status live region. The region is
 * created and mounted once when the panel opens; creating an aria-live node
 * inside renderList() and setting its message in the same tick meant screen
 * readers never observed a stable region, while the sibling preview region
 * stayed mounted. Live-region attributes belong to the creation path only.
 * @returns {boolean} false when no region was supplied
 */
export function syncHistoryEmptyStatus(region, message) {
  if (!region) return false;
  const text = typeof message === 'string' ? message : '';
  if (region.textContent !== text) region.textContent = text;
  return true;
}
// ECMA-402 ToDateTimeOptions("date", "any"): with no caller options,
// toLocaleString() fills in these seven fields as "numeric". Using that exact
// option bag keeps the emitted text byte-for-byte identical to the old
// toLocaleString() call in every locale (a bare DateTimeFormat would default
// to a date-only format and drop the time).
const HISTORY_TIME_FORMAT_OPTIONS = Object.freeze({
  year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
});

export function createHistoryUi(ctx) {
  const state = ctx.state;
  function restoreDocument(...a) { return ctx.restoreDocument(...a); }

  function formatTimestamp(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return '';
    return getDateTimeFormatter(HISTORY_TIME_FORMAT_KIND, HISTORY_TIME_FORMAT_OPTIONS)
      .format(new Date(num));
  }

  function openHistory() {
    if (!state.artifactId) {
      if (typeof window.showToast === 'function') {
        window.showToast('No document is open.', 'warning');
      }
      return;
    }
    if (typeof window.PlexiAPI === 'undefined' ||
        typeof window.PlexiAPI.getArtifactOps !== 'function') {
      if (typeof window.showToast === 'function') {
        window.showToast('Revision history is unavailable.', 'error');
      }
      return;
    }
    window.PlexiAPI.getArtifactOps(state.artifactId).then(function (res) {
      const ops = (res && (res.ops || (res.data && res.data.ops))) || [];
      renderHistoryPanel(ops);
    });
  }

  // The last panel built by renderHistoryPanel(), with the ops and
  // artifact it was built from. Re-opening the history while the panel
  // is already mounted (a repeat toolbar click, whose fetch resolves
  // to the same op log, or a duplicate renderHistoryPanel() call)
  // used to close and rebuild the whole panel from scratch -- every
  // element, summary, haystack, and timestamp -- discarding the
  // filter text, focus, label edits, and shown preview on the way
  // (measured: 149 createElement calls + 1 fragment for a 20-version
  // panel). When the incoming ops are unchanged and the panel is
  // still mounted, the retained panel is already exact, so the repeat
  // render skips the rebuild and returns it as-is. Explicitly closing
  // the panel clears the tracking, so a later open always rebuilds
  // fresh against whatever the log holds then.
  let lastRenderedPanel = null;
  let lastRenderedOps = null;
  let lastRenderedArtifactId = null;

  // Element-wise equality over the fields grouping and rendering
  // actually read (timestamps, actors, op types, snapshot content),
  // with a reference fast path per entry. The snapshot taken at build
  // time is a shallow copy of the entry references, so building it
  // reads no op fields; fields are only read here, on a repeat render
  // whose entries are fresh objects (a refetch).
  function historyOpsUnchanged(previous, next) {
    if (!previous || previous.length !== next.length) return false;
    for (let i = 0; i < next.length; i++) {
      const a = previous[i];
      const b = next[i];
      if (a === b) continue;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
      const opA = a.op || a;
      const opB = b.op || b;
      if (a.created_at !== b.created_at ||
          opA.created_at !== opB.created_at ||
          a.actor_id !== b.actor_id ||
          opA.actor_id !== opB.actor_id ||
          opA.op_type !== opB.op_type ||
          opA.fullContent !== opB.fullContent) {
        return false;
      }
    }
    return true;
  }

  function closeHistory() {
    const panel = document.getElementById('plexiscribe-history-panel');
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    lastRenderedPanel = null;
    lastRenderedOps = null;
    lastRenderedArtifactId = null;
  }

  function renderHistoryPanel(ops) {
    const opsArray = Array.isArray(ops) ? ops : [];
    if (lastRenderedPanel &&
        lastRenderedArtifactId === state.artifactId &&
        document.getElementById('plexiscribe-history-panel') === lastRenderedPanel &&
        historyOpsUnchanged(lastRenderedOps, opsArray)) {
      // Identical ops for the artifact whose panel is already mounted:
      // the retained panel (rows, filter, preview, focus) is exact.
      return lastRenderedPanel;
    }
    closeHistory();
    const versions = groupHistoryOps(ops);
    // A summary is a pure function of a version's `ops`, and those ops are
    // fixed for the lifetime of this panel: a renderHistoryPanel() call
    // with a changed op log closes the old panel before building a new
    // one (an unchanged repeat returns the mounted panel, see above).
    // Computing each summary
    // once here removes the duplicate summarizeVersion() work the filter
    // predicate and the row renderer used to each repeat on EVERY filter
    // keystroke (O(total ops) per keystroke for an unchanged string).
    const summaries = versions.map((version) => summarizeVersion(version));
    // Same lifetime argument for the version timestamp text: it is a pure
    // function of the fixed `version.created_at`, but renderList() runs on
    // every filter keystroke, the label-change handler repaints it, and
    // showPreview() formats it again on open. Formatting once here (one
    // cached Intl formatter, one format per version) removes those
    // per-keystroke / per-open Intl.DateTimeFormat.format() calls; the
    // per-op timestamps in the preview are handled separately below,
    // formatted lazily on first preview since most versions are never
    // previewed.
    const formattedCreatedAt = versions.map((version) => formatTimestamp(version.created_at));
    // The filter predicate's haystack is the same kind of panel-fixed pure
    // function of actor + summary + generated label, but renderList() used
    // to rebuild it -- one string concatenation and one full toLowerCase()
    // per version -- on EVERY keystroke (measured: 250 versions cost 250
    // haystack lowercasings and ~30k re-lowered characters per keystroke).
    // Lowercase each haystack once here, beside the summaries it derives
    // from, so a keystroke only runs includes() against the retained
    // string. The retained array is bounded by MAX_HISTORY_VERSIONS and the
    // actor/summary/label lengths already capped in grouping/summarizing,
    // and it dies with the panel like the caches above.
    const filterHaystacks = versions.map((version, i) =>
      (version.actor + ' ' + summaries[i] + ' ' + version.label).toLowerCase());
    // Per-op preview timestamps have the same panel lifetime, but are only
    // needed for the one version being previewed -- most versions are never
    // previewed, so formatting them all up front would waste the work the
    // version-timestamp cache above just saved. Format a version's op
    // timestamps lazily on its first preview and cache them keyed by the
    // version object (WeakMap, so the cache dies with the panel): re-opening
    // the same version (A -> B -> A) then costs zero Intl format calls
    // instead of one per op on every open.
    const formattedOpTimes = new WeakMap();
    // The built preview sections (heading, summary, snapshot snippet, ops
    // list) are likewise pure functions of the fixed version for the panel
    // lifetime, but showPreview() rebuilt every one on EVERY open --
    // including re-opening a version already previewed (A -> B -> A): one
    // createElement per op plus one text concatenation per op, and, for a
    // snapshot, snapshotSnippet()'s two regex passes over the ENTIRE
    // snapshot document to produce at most 241 chars (measured ~7.3ms per
    // open on a 175k-char snapshot). Cache the built sections keyed by the
    // version object (WeakMap, so the cache dies with the panel) and
    // re-append the retained nodes on later opens, exactly like the cached
    // rows above: a re-open then costs zero createElement calls, zero
    // snapshotSnippet passes, and zero op_type reads. The sections carry no
    // listeners and are never mutated after build (the heading uses the
    // fixed generated label/actor/timestamp, as before), so moving them
    // between the fragment and the preview pane cannot go stale.
    const previewSections = new WeakMap();
    // Track the version whose retained sections are currently mounted in
    // the preview pane. Re-clicking that version's Preview button (the
    // A -> A reopen, as opposed to A -> B -> A) still built a mount
    // fragment and remounted the identical sections with replaceChildren
    // -- 1 fragment + 1 mount moving the same nodes to the same place,
    // and a needless re-announcement from the aria-live preview region
    // (measured: 1 fragment + 1 mount per consecutive repeat click).
    // Showing a different version clears the easy path by replacing the
    // tracked version, so switching previews still mounts exactly once.
    let shownPreviewVersion = null;
    // Row elements have the same panel lifetime: renderList() runs on every
    // filter keystroke, and a row's elements, listeners, and label field are
    // pure functions of its (fixed) version, summary, and formatted
    // timestamp. Cache each built row by version index and re-append the
    // retained node on later renders instead of rebuilding ~7 elements and
    // 3 listeners per visible row per keystroke (140 createElement calls
    // for a 20-version keystroke). The rename handler already refreshes the
    // retained label/buttons in place, so a reused row never shows a stale
    // name, and an uncommitted label-field value survives filtering. The
    // cache dies with the panel and is keyed by index into this panel's
    // fixed `versions` array.
    const rowCache = new Map();
    // The no-results paragraph is likewise a pure function of its message
    // (two fixed strings for the panel lifetime), but renderList() built a
    // fresh one -- createElement, class/text writes, fragment, and a list
    // remount -- on EVERY keystroke while the filter matched nothing
    // (measured: 1 createElement + 1 fragment + 1 mount per no-match
    // keystroke, replacing a paragraph with identical text). Retain one
    // node per message and track the message currently mounted, so a
    // repeat no-match render neither rebuilds nor remounts it. Showing
    // rows again clears the tracked message, so the retained node
    // remounts (with zero builds) when the filter stops matching again.
    const emptyNodes = new Map();
    let shownEmptyMessage = null;
    // Track the visible-row signature currently mounted in the list.
    // Successive filter keystrokes often narrow the needle without
    // changing the visible set (e -> ed -> edi -> edit against summaries
    // that all contain "edit", or a repeat/trailing-space/case-only
    // keystroke): measured 1 fragment + 1 list mount + one move per
    // visible row per such keystroke, remounting identical retained
    // rows into the same place. Mirror the empty-state and preview
    // retention: when the visible indices are unchanged, neither
    // rebuild nor remount. Showing the empty state clears the
    // signature, so returning rows mounts exactly once (zero builds).
    let shownVisibleSignature = null;
    // Null-prototype label map: version keys are attacker-influenced strings,
    // so inherited Object.prototype keys must never be readable as labels.
    const labels = state.historyLabels || (state.historyLabels = Object.create(null));
    const panel = document.createElement('div');
    panel.id = 'plexiscribe-history-panel';
    panel.className = 'plexiscribe-history-panel';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', 'Revision history');

    const head = document.createElement('div');
    head.className = 'plexiscribe-history-head';
    const title = document.createElement('h3');
    title.textContent = 'Revision history';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.title = 'Close version history';
    closeBtn.setAttribute('aria-label', 'Close version history');
    closeBtn.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
    closeBtn.addEventListener('click', closeHistory);
    head.append(title, closeBtn);
    panel.appendChild(head);

    const filter = document.createElement('input');
    filter.type = 'search';
    filter.className = 'plexiscribe-history-filter';
    filter.placeholder = 'Filter by author or operation…';
    filter.setAttribute('aria-label', 'Filter versions');
    panel.appendChild(filter);

    const list = document.createElement('div');
    list.className = 'plexiscribe-history-list';
    panel.appendChild(list);

    // The filter's no-results copy is a status message. Keep its live region
    // mounted on the panel from the moment the panel opens, matching the
    // persistent preview region below. renderList() used to create a fresh
    // aria-live paragraph on every keystroke, so assistive tech never saw a
    // region before its text changed.
    const emptyStatus = document.createElement('p');
    emptyStatus.className = 'plexiscribe-history-empty-live pcx-sr-only';
    emptyStatus.setAttribute('role', 'status');
    emptyStatus.setAttribute('aria-live', 'polite');
    emptyStatus.setAttribute('aria-atomic', 'true');
    emptyStatus.textContent = '';
    panel.appendChild(emptyStatus);

    const preview = document.createElement('div');
    preview.className = 'plexiscribe-history-preview hidden';
    preview.setAttribute('aria-live', 'polite');
    preview.setAttribute('tabindex', '0');
    preview.setAttribute('role', 'region');
    preview.setAttribute('aria-label', 'Version preview');
    panel.appendChild(preview);

    function showPreview(version, summaryText, formattedTime) {
      // Build into a detached fragment and mount once: the preview pane is
      // live in the already-mounted panel, so appending each section to it
      // forced repeated style/layout invalidations for nodes built detached
      // anyway. Reuse the summary precomputed for the row (summaries array)
      // instead of re-walking every op with summarizeVersion() per open, and
      // reuse the version timestamp formatted once for the panel instead of
      // re-formatting it on every open. The sections themselves are built
      // only on this version's first preview and then retained in
      // previewSections (see above), so re-opens mount the identical nodes
      // with no rebuilding; the caller always passes this panel's fixed
      // summary/timestamp for the version, so the first build captures the
      // same values every later open would have rebuilt.
      if (shownPreviewVersion === version &&
          !preview.classList.contains('hidden')) {
        // This version's retained sections are already mounted and
        // visible: neither rebuild nor remount them for this click.
        return;
      }
      const fragment = document.createDocumentFragment();
      let sections = previewSections.get(version);
      if (!sections) {
        sections = [];
        const heading = document.createElement('div');
        heading.className = 'plexiscribe-history-preview-title';
        heading.textContent = version.label + ' · ' +
          ((formattedTime !== undefined ? formattedTime : formatTimestamp(version.created_at)) || 'unknown time') + ' · by ' + version.actor;
        sections.push(heading);

        const summary = document.createElement('div');
        summary.className = 'plexiscribe-history-preview-summary';
        summary.textContent = summaryText !== undefined ? summaryText : summarizeVersion(version);
        sections.push(summary);

        if (version.snapshot) {
          const snippet = document.createElement('p');
          snippet.className = 'plexiscribe-history-preview-snippet';
          snippet.textContent = snapshotSnippet(version) || '(empty document)';
          sections.push(snippet);
        }

        const opsList = document.createElement('ul');
        opsList.className = 'plexiscribe-history-preview-ops';
        const opsFragment = document.createDocumentFragment();
        let opTimes = formattedOpTimes.get(version);
        if (!opTimes) {
          opTimes = version.ops.map((entry) => formatTimestamp(entry.created_at) || 'recent');
          formattedOpTimes.set(version, opTimes);
        }
        for (let i = version.ops.length - 1; i >= 0; i -= 1) {
          const entry = version.ops[i];
          const op = entry.op || entry;
          const item = document.createElement('li');
          item.textContent = (op.op_type || 'edit') + ' · ' +
            (entry.actor_id != null ? 'user ' + entry.actor_id : '') + ' · ' +
            opTimes[i];
          opsFragment.appendChild(item);
        }
        opsList.appendChild(opsFragment);
        sections.push(opsList);
        previewSections.set(version, sections);
      }
      for (const section of sections) fragment.appendChild(section);
      preview.replaceChildren(fragment);
      preview.classList.remove('hidden');
      shownPreviewVersion = version;
    }

    function renderList(query) {
      const needle = String(query || '').trim().toLowerCase();
      // Carry the precomputed summary and formatted timestamp alongside each
      // version so the filter and the row below share one value instead of
      // deriving either twice.
      const visible = [];
      for (let i = 0; i < versions.length; i++) {
        const version = versions[i];
        const summary = summaries[i];
        if (needle && !filterHaystacks[i].includes(needle)) {
          continue;
        }
        visible.push({ version, summary, formattedTime: formattedCreatedAt[i], index: i });
      }
      const emptyMessage = visible.length ? '' : (versions.length
        ? 'No versions match that filter.'
        : 'No saved revisions yet. Edits are recorded as you type.');
      // Mirror the outcome into the one region that has been mounted since the
      // panel opened. An unchanged filter writes nothing; a cleared filter
      // empties the text rather than removing the region.
      syncHistoryEmptyStatus(emptyStatus, emptyMessage);

      // Build into a detached fragment and mount once with
      // replaceChildren(fragment): renderList() runs on every filter
      // keystroke against the already-mounted panel, so clearing with
      // innerHTML and then appending the fragment forced two live
      // mutations per keystroke for rows that were built detached anyway.
      // replaceChildren() swaps the old rows for the new fragment in one.
      if (!visible.length) {
        shownVisibleSignature = null;
        // An identical empty state is already mounted: neither rebuild nor
        // remount its retained paragraph for this keystroke.
        if (shownEmptyMessage !== emptyMessage) {
          let empty = emptyNodes.get(emptyMessage);
          if (!empty) {
            empty = document.createElement('p');
            empty.className = 'plexiscribe-history-empty';
            // Visible mirror for sighted users only. Announcements belong to
            // the retained emptyStatus region, never to this paragraph.
            empty.textContent = emptyMessage;
            emptyNodes.set(emptyMessage, empty);
          }
          const fragment = document.createDocumentFragment();
          fragment.appendChild(empty);
          list.replaceChildren(fragment);
          shownEmptyMessage = emptyMessage;
        }
        return;
      }
      shownEmptyMessage = null;
      let visibleSignature = '';
      for (const entry of visible) {
        visibleSignature += (visibleSignature ? ',' : '') + entry.index;
      }
      if (visibleSignature === shownVisibleSignature) {
        // The identical visible rows are already mounted (retained label
        // edits included, in place): neither rebuild nor remount them.
        return;
      }
      shownVisibleSignature = visibleSignature;
      const fragment = document.createDocumentFragment();
      visible.forEach(({ version, summary, formattedTime, index }) => {
        const cachedRow = rowCache.get(index);
        if (cachedRow) {
          fragment.appendChild(cachedRow);
          return;
        }
        const row = document.createElement('div');
        row.className = 'plexiscribe-history-row';
        const meta = document.createElement('div');
        meta.className = 'plexiscribe-history-meta';
        const displayLabel = labelOf(version, labels);
        const label = document.createElement('span');
        label.className = 'plexiscribe-history-label';
        label.textContent = displayLabel + (version.created_at ? ' · ' + formattedTime : '');
        const actor = document.createElement('span');
        actor.className = 'plexiscribe-history-actor';
        actor.textContent = 'by user ' + version.actor + ' · ' + summary;
        meta.append(label, actor);
        row.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'plexiscribe-history-actions';
        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'btn btn-secondary btn-sm';
        previewBtn.textContent = 'Preview';
        previewBtn.setAttribute('aria-label', 'Preview ' + displayLabel);
        previewBtn.addEventListener('click', () => showPreview(version, summary, formattedTime));
        actions.appendChild(previewBtn);

        let restoreBtn = null;
        if (version.snapshot) {
          restoreBtn = document.createElement('button');
          restoreBtn.type = 'button';
          restoreBtn.className = 'btn btn-secondary btn-sm';
          restoreBtn.textContent = 'Restore';
          restoreBtn.setAttribute('aria-label', 'Restore ' + displayLabel);
          restoreBtn.addEventListener('click', function () {
            restoreDocument(version.snapshot);
            if (typeof window.showToast === 'function') {
              window.showToast('Revision restored', 'success');
            }
          });
          actions.appendChild(restoreBtn);
        }
        const labelInput = document.createElement('input');
        labelInput.type = 'text';
        labelInput.className = 'plexiscribe-history-label-input';
        labelInput.placeholder = 'Name this checkpoint';
        const versionLabelKey = versionKey(version);
        labelInput.value = Object.prototype.hasOwnProperty.call(labels, versionLabelKey)
          ? labels[versionLabelKey] : '';
        labelInput.setAttribute('aria-label', 'Label for ' + displayLabel);
        labelInput.addEventListener('change', function () {
          const value = String(labelInput.value || '').trim().slice(0, MAX_LABEL_LENGTH);
          if (value) {
            // Bound the map: updates to existing keys stay allowed, but once
            // the budget is spent no new checkpoint names are stored.
            if (Object.prototype.hasOwnProperty.call(labels, versionLabelKey) ||
                Object.keys(labels).length < MAX_HISTORY_LABELS) {
              labels[versionLabelKey] = value;
            }
          } else {
            delete labels[versionLabelKey];
          }
          const named = labelOf(version, labels);
          label.textContent = named + (version.created_at ? ' · ' + formattedTime : '');
          previewBtn.setAttribute('aria-label', 'Preview ' + named);
          // The visible label and the Preview button were refreshed here, but
          // the Restore button and the label field kept the names built from
          // the previous checkpoint label until the whole panel was rebuilt.
          // Refresh every retained name from the same resolved label so a
          // rename never leaves a stale accessible name behind.
          if (restoreBtn) restoreBtn.setAttribute('aria-label', 'Restore ' + named);
          labelInput.setAttribute('aria-label', 'Label for ' + named);
        });
        actions.appendChild(labelInput);
        row.appendChild(actions);
        rowCache.set(index, row);
        fragment.appendChild(row);
      });
      list.replaceChildren(fragment);
    }

    filter.addEventListener('input', () => renderList(filter.value));
    // Mount the panel before the first render so the persistent live region
    // is already in the accessibility tree when its text is first written.
    document.body.appendChild(panel);
    renderList('');
    // The "History" toolbar button that opens this side panel lives outside
    // it in DOM order, so focus used to stay on the trigger and keyboard users
    // could neither reach the panel nor dismiss it without a long Tab tour.
    // Land focus on the panel's Close control on open.
    if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();
    lastRenderedPanel = panel;
    lastRenderedOps = opsArray.slice();
    lastRenderedArtifactId = state.artifactId;
    return panel;
  }

  return {
    openHistory,
    renderHistoryPanel,
    closeHistory,
    formatTimestamp,
  };
}
