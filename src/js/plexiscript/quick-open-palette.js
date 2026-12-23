// Quick Open palette (Ctrl+P): fuzzy file search with recent-file weighting.
// Ranking lives in the DOM-free quick-open-rank.js / recent-files.js modules.
import { rankQuickOpen, matchBadge } from './quick-open-rank.js';
import { touchRecent, pruneRecent } from './recent-files.js';
import { createQuickOpenDebouncer } from './quick-open-debounce.js';
import { isEditableTarget } from '../app/shortcut-guard.js';

/**
 * True for the global Ctrl/Cmd+P quick-open chord, except when the event came
 * from a text field or an editable region. open() focuses its own search
 * input, so firing the chord there moved focus and dropped in-progress text.
 * Shared with the document-level listener below so both agree on the guard.
 *
 * @param {KeyboardEvent} event
 */
export function isQuickOpenShortcut(event) {
  if (!event || isEditableTarget(event.target)) return false;
  return Boolean(event.ctrlKey || event.metaKey)
    && String(event.key).toLowerCase() === 'p';
}

export function createQuickOpenPalette(ctx) {
  var MODAL_ID = ctx.MODAL_ID;
  var state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function switchActiveFile(...a) { return ctx.switchActiveFile(...a); }

  var panel = null;
  var input = null;
  var entries = [];
  var activeIndex = 0;
  var globalKeyHandler = null;
  var opener = null;
  var count = null;
  // Free-text typing rescans every project file (rankQuickOpen) and rebuilds
  // up to 50 result rows. Coalesce keystroke bursts into one application;
  // opening the palette and arrow-key navigation stay synchronous.
  var filterDebouncer = createQuickOpenDebouncer(function (value) { render(value); });

  function recent() {
    if (!Array.isArray(state.recentFiles)) state.recentFiles = [];
    state.recentFiles = pruneRecent(state.recentFiles, Date.now());
    return state.recentFiles;
  }

  function isOpen() {
    return !!panel;
  }

  function open() {
    // Remember the control that opened the palette so dismissal can hand
    // focus back instead of dropping it on <body>. A re-open while the
    // palette still holds focus keeps the original opener.
    var active = typeof document !== 'undefined' ? document.activeElement : null;
    var inside = !!(panel && active && panel.contains && panel.contains(active));
    var priorOpener = opener;
    close();
    opener = inside ? priorOpener
      : (active && active !== document.body && typeof active.focus === 'function' ? active : null);
    panel = document.createElement('div');
    panel.className = 'plexiscript-overlay plexiscript-quick-open';
    panel.id = 'plexiscript-quick-open-v2';

    var head = document.createElement('div');
    head.className = 'plexiscript-quick-open-head';
    input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexiscript-quick-open-input';
    input.placeholder = 'Go to file… (fuzzy + recent)';
    input.setAttribute('aria-label', 'Quick open file');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', 'plexiscript-quick-open-v2-list');
    input.addEventListener('input', function () { filterDebouncer.schedule(input.value); });
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('aria-label', 'Close quick open');
    closeBtn.textContent = '\u00d7';
    closeBtn.title = 'Close (Esc)';
    closeBtn.addEventListener('click', () => close(true));
    head.appendChild(input);
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var list = document.createElement('div');
    list.id = 'plexiscript-quick-open-v2-list';
    list.className = 'plexiscript-quick-open-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Quick open files');
    panel.appendChild(list);

    // Dynamic result-count copy ("No matching files" / "N matching files")
    // is a status message. Keep it in ONE polite live region created here,
    // not inside render(), so assistive tech observes text changes across
    // queries rather than a node torn down on every render.
    count = document.createElement('div');
    count.id = 'plexiscript-quick-open-v2-count';
    count.className = 'plexiscript-quick-open-count pcx-sr-only';
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    count.setAttribute('aria-atomic', 'true');
    count.textContent = '';
    panel.appendChild(count);

    var hint = document.createElement('div');
    hint.className = 'plexiscript-quick-open-hint';
    hint.textContent = '\u2191\u2193 navigate \u00b7 Enter open \u00b7 Esc close';
    panel.appendChild(hint);

    panel.addEventListener('keydown', onKeydown);
    document.body.appendChild(panel);
    render('');
    input.focus();
  }

  function close(restoreFocus = false) {
    // Drop a queued filter application so it cannot repaint a closed palette.
    filterDebouncer.cancel();
    if (panel) {
      if (input) {
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
      }
      panel.remove();
    }
    panel = null;
    input = null;
    count = null;
    entries = [];
    activeIndex = 0;
    // Removing the focused combobox drops focus to <body>. Escape and the
    // explicit close button hand focus back to the invoking control; Tab
    // and selection let focus move on naturally.
    var previous = opener;
    opener = null;
    if (restoreFocus && previous && previous.isConnected !== false &&
        typeof previous.focus === 'function' &&
        (typeof document.contains !== 'function' || document.contains(previous))) {
      previous.focus();
    }
  }

  function render(query) {
    if (!panel) return;
    var list = panel.querySelector('.plexiscript-quick-open-list');
    if (!list) return;
    entries = rankQuickOpen(query || '', state.files || [], recent(), { limit: 50 });
var totalMatches = Number(entries.totalMatches) || entries.length;
activeIndex = 0;
    list.innerHTML = '';

    // Mirror the count into the persistent live region. Compare before
    // writing so an unchanged query does not re-announce stale text.
    var countText = entries.length === 0
      ? 'No matching files'
      : String(entries.length) + (entries.length === 1 ? ' matching file' : ' matching files');
    if (count && count.textContent !== countText) count.textContent = countText;

    if (!entries.length) {
      var empty = document.createElement('div');
      empty.className = 'plexiscript-quick-open-empty';
      empty.textContent = 'No matching files';
      list.appendChild(empty);
      syncActiveDescendant();
      return;
    }

    entries.forEach(function (entry, index) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'plexiscript-quick-open-row' + (index === activeIndex ? ' active' : '');
      row.id = 'plexiscript-quick-open-v2-option-' + index;
      row.setAttribute('data-index', String(index));
      row.setAttribute('role', 'option');
row.setAttribute('aria-setsize', String(totalMatches));
row.setAttribute('aria-posinset', String(index + 1));
row.setAttribute('aria-selected', index === activeIndex ? 'true' : 'false');

      var name = document.createElement('span');
      name.className = 'qo-name';
      name.textContent = entry.file && entry.file.name ? entry.file.name : String(entry.file);
      row.appendChild(name);

      var badgeText = matchBadge(entry);
      if (badgeText) {
        var badge = document.createElement('span');
        badge.className = 'qo-recent-badge';
        badge.textContent = badgeText;
        row.appendChild(badge);
      }

      row.addEventListener('click', function () { select(index); });
      list.appendChild(row);
    });
    syncActiveDescendant();
  }

  // Focus stays in the combobox while the list is open, so its
  // aria-activedescendant must follow the highlighted option. With no
  // selectable rows, announce no active option.
  function syncActiveDescendant() {
    if (!panel || !input) return;
    var rows = panel.querySelectorAll('.plexiscript-quick-open-row');
    var active = rows[activeIndex];
    if (entries.length && active && active.id) {
      input.setAttribute('aria-activedescendant', active.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function setActive(next) {
    if (!panel || !entries.length) return;
    var rows = panel.querySelectorAll('.plexiscript-quick-open-row');
    if (!rows.length) return;
    activeIndex = (next + rows.length) % rows.length;
    rows.forEach(function (row, i) {
      var active = i === activeIndex;
      row.classList.toggle('active', active);
      row.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    syncActiveDescendant();
    if (rows[activeIndex] && rows[activeIndex].scrollIntoView) {
      rows[activeIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function select(index) {
    var entry = entries[index];
    if (!entry || !entry.file) return;
    var id = entry.file.id;
    close();
    state.recentFiles = touchRecent(state.recentFiles || [], id, Date.now());
    switchActiveFile(id);
  }

  // Keys that act on the rendered result list. Free-text filtering is
  // debounced, so a pending query must be applied before any of these run:
  // otherwise Enter opens (and the arrows move over) a file from the stale
  // list that no longer matches what the user typed.
  var RESULT_KEYS = { ArrowDown: true, ArrowUp: true, Enter: true };

  function onKeydown(e) {
    if (filterDebouncer.pending && RESULT_KEYS[e.key] && input) {
      filterDebouncer.cancel();
      render(input.value);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      select(activeIndex);
    } else if (e.key === 'Tab') {
      // Dismiss on Tab and let the browser move focus on normally. Closing
      // keeps focus from escaping to background controls while still open.
      close();
    }
  }

  /** Bind Ctrl+P globally (callers that already bind it can skip this). */
  function bindGlobalShortcut() {
    if (globalKeyHandler) return;
    globalKeyHandler = function (e) {
      if (!isQuickOpenShortcut(e)) return;
      e.preventDefault();
      open();
    };
    document.addEventListener('keydown', globalKeyHandler);
  }

  function unbindGlobalShortcut() {
    if (!globalKeyHandler) return;
    document.removeEventListener('keydown', globalKeyHandler);
    globalKeyHandler = null;
  }

  function destroy() {
    close();
    unbindGlobalShortcut();
  }

  return {
    open,
    close,
    render,
    setActive,
    select,
    onKeydown,
    bindGlobalShortcut,
    unbindGlobalShortcut,
    isOpen,
    destroy,
  };
}

export default { createQuickOpenPalette };
