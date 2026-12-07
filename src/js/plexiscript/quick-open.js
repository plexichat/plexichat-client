// Quick Open (Ctrl+P): a fuzzy file palette over the current project's files.
// UI-only; ranking lives in the DOM-free fuzzy.js module.
import { fuzzySearch } from './fuzzy.js';

/**
 * Paint the Quick Open combobox's disclosure state onto aria-expanded. The v1
 * palette announced `aria-expanded="true"` on open but never collapsed it, so
 * assistive tech kept reporting an open popup after Escape, selection or the
 * close button. Every paint path (open, list re-render, close) goes through
 * this one helper so the attribute never goes stale. Plain-object safe, so
 * the contract stays testable without a layout engine.
 *
 * @param {{setAttribute?: Function}} [input] Combobox input to paint.
 * @param {boolean} expanded Whether the result popup is visible.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setQuickOpenExpanded(input, expanded) {
  var value = expanded ? 'true' : 'false';
  if (input && typeof input.setAttribute === 'function') {
    input.setAttribute('aria-expanded', value);
  }
  return value;
}

export function createQuickOpen(ctx) {
  const state = ctx.state;
  function switchActiveFile(...a) { return ctx.switchActiveFile(...a); }

  var panel = null;
  var input = null;
  var currentMatches = [];
  var activeIndex = 0;

  function closeQuickOpen() {
    if (panel) {
      // Every dismissal path funnels here. Collapse the combobox before it is
      // torn down so no stale expanded state survives the close.
      setQuickOpenExpanded(input, false);
      if (input && typeof input.removeAttribute === 'function') {
        input.removeAttribute('aria-activedescendant');
      }
      panel.remove();
    }
    panel = null;
    input = null;
    currentMatches = [];
    activeIndex = 0;
  }

  function openQuickOpen() {
    closeQuickOpen();
    panel = document.createElement('div');
    panel.className = 'plexiscript-overlay plexiscript-quick-open';
    panel.id = 'plexiscript-quick-open';

    var head = document.createElement('div');
    head.className = 'plexiscript-quick-open-head';
    input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexiscript-quick-open-input';
    input.placeholder = 'Go to file… (type to filter)';
    input.setAttribute('aria-label', 'Quick open file');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    setQuickOpenExpanded(input, true);
    input.setAttribute('aria-controls', 'plexiscript-quick-open-list');
    input.addEventListener('input', function () { renderResults(input.value); });
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('aria-label', 'Close quick open');
    closeBtn.textContent = '\u00d7';
    closeBtn.title = 'Close (Esc)';
    closeBtn.addEventListener('click', closeQuickOpen);
    head.appendChild(input);
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var list = document.createElement('div');
    list.className = 'plexiscript-quick-open-list';
    list.id = 'plexiscript-quick-open-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Quick open files');
    panel.appendChild(list);

    var hint = document.createElement('div');
    hint.className = 'plexiscript-quick-open-hint';
    hint.textContent = '\u2191\u2193 navigate \u00b7 Enter open \u00b7 Esc close';
    panel.appendChild(hint);

    panel.addEventListener('keydown', onQuickOpenKeydown);
    document.body.appendChild(panel);
    renderResults('');
    input.focus();
  }

  function renderResults(query) {
    if (!panel) return;
    var list = panel.querySelector('.plexiscript-quick-open-list');
    if (!list) return;
    // Repainting the result list does not close the palette: keep the
    // announced disclosure state in lockstep with the still-visible popup.
    setQuickOpenExpanded(input, true);
    currentMatches = fuzzySearch(query || '', state.files || [], 50);
    activeIndex = 0;
    list.innerHTML = '';
    if (!currentMatches.length) {
      var empty = document.createElement('div');
      empty.className = 'plexiscript-quick-open-empty';
      empty.textContent = 'No matching files';
      list.appendChild(empty);
      syncActiveDescendant();
      return;
    }
    currentMatches.forEach(function (file, i) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'plexiscript-quick-open-row' + (i === activeIndex ? ' active' : '');
      row.id = 'plexiscript-quick-open-option-' + i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === activeIndex ? 'true' : 'false');
      row.setAttribute('data-index', String(i));
      row.textContent = file.name;
      row.addEventListener('click', function () { selectMatch(i); });
      list.appendChild(row);
    });
    syncActiveDescendant();
  }

  // Focus stays on the combobox while the list is open, so its
  // aria-activedescendant must follow the visually highlighted option. With
  // no selectable rows, announce no active option.
  function syncActiveDescendant() {
    if (!panel || !input) return;
    var rows = panel.querySelectorAll('.plexiscript-quick-open-row');
    var active = rows[activeIndex];
    if (rows.length && active && active.id) {
      input.setAttribute('aria-activedescendant', active.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function setActive(next) {
    if (!panel || !currentMatches.length) return;
    var rows = panel.querySelectorAll('.plexiscript-quick-open-row');
    if (!rows.length) return;
    activeIndex = (next + rows.length) % rows.length;
    rows.forEach(function (row, i) {
      var active = i === activeIndex;
      row.classList.toggle('active', active);
      row.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    syncActiveDescendant();
    if (rows[activeIndex]) rows[activeIndex].scrollIntoView({ block: 'nearest' });
  }

  function selectMatch(index) {
    var file = currentMatches[index];
    if (!file) return;
    closeQuickOpen();
    switchActiveFile(file.id);
  }

  function onQuickOpenKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeQuickOpen();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectMatch(activeIndex);
    }
  }

  return {
    openQuickOpen,
    closeQuickOpen,
    renderResults,
    setActive,
    selectMatch,
    onQuickOpenKeydown,
  };
}
