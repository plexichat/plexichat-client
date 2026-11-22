// Revision history UI with a version browser: ops are grouped into reviewable
// revisions, each with a preview and (for saved snapshots) a restore action.
import {
  groupHistoryOps, summarizeVersion, snapshotSnippet, versionKey, labelOf,
  MAX_LABEL_LENGTH, MAX_HISTORY_LABELS,
} from './history-versions.js';

export function createHistoryUi(ctx) {
  const state = ctx.state;
  function restoreDocument(...a) { return ctx.restoreDocument(...a); }

  function formatTimestamp(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return '';
    return new Date(num).toLocaleString();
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

  function closeHistory() {
    const panel = document.getElementById('plexiscribe-history-panel');
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
  }

  function renderHistoryPanel(ops) {
    closeHistory();
    const versions = groupHistoryOps(ops);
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
    const title = document.createElement('h4');
    title.textContent = 'Revision history';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.title = 'Close';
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

    const preview = document.createElement('div');
    preview.className = 'plexiscribe-history-preview hidden';
    preview.setAttribute('aria-live', 'polite');
    panel.appendChild(preview);

    function showPreview(version) {
      preview.innerHTML = '';
      const heading = document.createElement('div');
      heading.className = 'plexiscribe-history-preview-title';
      heading.textContent = version.label + ' · ' +
        (formatTimestamp(version.created_at) || 'unknown time') + ' · by ' + version.actor;
      preview.appendChild(heading);

      const summary = document.createElement('div');
      summary.className = 'plexiscribe-history-preview-summary';
      summary.textContent = summarizeVersion(version);
      preview.appendChild(summary);

      if (version.snapshot) {
        const snippet = document.createElement('p');
        snippet.className = 'plexiscribe-history-preview-snippet';
        snippet.textContent = snapshotSnippet(version) || '(empty document)';
        preview.appendChild(snippet);
      }

      const opsList = document.createElement('ul');
      opsList.className = 'plexiscribe-history-preview-ops';
      version.ops.slice().reverse().forEach((entry) => {
        const op = entry.op || entry;
        const item = document.createElement('li');
        item.textContent = (op.op_type || 'edit') + ' · ' +
          (entry.actor_id != null ? 'user ' + entry.actor_id : '') + ' · ' +
          (formatTimestamp(entry.created_at) || 'recent');
        opsList.appendChild(item);
      });
      preview.appendChild(opsList);
      preview.classList.remove('hidden');
    }

    function renderList(query) {
      list.innerHTML = '';
      const needle = String(query || '').trim().toLowerCase();
      const visible = versions.filter((v) => !needle ||
        (v.actor + ' ' + summarizeVersion(v) + ' ' + v.label).toLowerCase().includes(needle));
      if (!visible.length) {
        const empty = document.createElement('p');
        empty.className = 'plexiscribe-history-empty';
        empty.textContent = versions.length
          ? 'No versions match that filter.'
          : 'No saved revisions yet. Edits are recorded as you type.';
        list.appendChild(empty);
        return;
      }
      visible.forEach((version) => {
        const row = document.createElement('div');
        row.className = 'plexiscribe-history-row';
        const meta = document.createElement('div');
        meta.className = 'plexiscribe-history-meta';
        const displayLabel = labelOf(version, labels);
        const label = document.createElement('span');
        label.className = 'plexiscribe-history-label';
        label.textContent = displayLabel + (version.created_at ? ' · ' + formatTimestamp(version.created_at) : '');
        const actor = document.createElement('span');
        actor.className = 'plexiscribe-history-actor';
        actor.textContent = 'by user ' + version.actor + ' · ' + summarizeVersion(version);
        meta.append(label, actor);
        row.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'plexiscribe-history-actions';
        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'btn btn-secondary btn-sm';
        previewBtn.textContent = 'Preview';
        previewBtn.setAttribute('aria-label', 'Preview ' + displayLabel);
        previewBtn.addEventListener('click', () => showPreview(version));
        actions.appendChild(previewBtn);

        if (version.snapshot) {
          const restoreBtn = document.createElement('button');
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
          label.textContent = named + (version.created_at ? ' · ' + formatTimestamp(version.created_at) : '');
          previewBtn.setAttribute('aria-label', 'Preview ' + named);
        });
        actions.appendChild(labelInput);
        row.appendChild(actions);
        list.appendChild(row);
      });
    }

    filter.addEventListener('input', () => renderList(filter.value));
    renderList('');
    document.body.appendChild(panel);
    return panel;
  }

  return {
    openHistory,
    renderHistoryPanel,
    closeHistory,
    formatTimestamp,
  };
}
