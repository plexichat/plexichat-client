// Quick Open (Ctrl+P): a fuzzy file palette over the current project's files.
// UI-only; ranking lives in the DOM-free fuzzy.js module.
import { fuzzySearch } from './fuzzy.js';

export function createQuickOpen(ctx) {
  const state = ctx.state;
  function switchActiveFile(...a) { return ctx.switchActiveFile(...a); }

  var panel = null;
  var input = null;
  var currentMatches = [];
  var activeIndex = 0;

  function closeQuickOpen() {
    if (panel) panel.remove();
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
    input.addEventListener('input', function () { renderResults(input.value); });
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = '\u00d7';
    closeBtn.title = 'Close (Esc)';
    closeBtn.addEventListener('click', closeQuickOpen);
    head.appendChild(input);
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var list = document.createElement('div');
    list.className = 'plexiscript-quick-open-list';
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
    currentMatches = fuzzySearch(query || '', state.files || [], 50);
    activeIndex = 0;
    list.innerHTML = '';
    if (!currentMatches.length) {
      var empty = document.createElement('div');
      empty.className = 'plexiscript-quick-open-empty';
      empty.textContent = 'No matching files';
      list.appendChild(empty);
      return;
    }
    currentMatches.forEach(function (file, i) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'plexiscript-quick-open-row' + (i === activeIndex ? ' active' : '');
      row.setAttribute('data-index', String(i));
      row.textContent = file.name;
      row.addEventListener('click', function () { selectMatch(i); });
      list.appendChild(row);
    });
  }

  function setActive(next) {
    if (!panel || !currentMatches.length) return;
    var rows = panel.querySelectorAll('.plexiscript-quick-open-row');
    if (!rows.length) return;
    activeIndex = (next + rows.length) % rows.length;
    rows.forEach(function (row, i) { row.classList.toggle('active', i === activeIndex); });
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
