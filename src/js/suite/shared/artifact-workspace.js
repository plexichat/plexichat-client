/**
 * Shared artifact workspace surface.
 *
 * PlexiScribe, PlexiScript, and PlexiBoard are all backed by the same artifact
 * domain (type ``plexiscribe`` / ``plexiscript`` / ``whiteboard``). This module
 * renders a real full-page workspace inside the PlexiSuite shell for any of
 * them: a header with breadcrumb/back, a status badge, and actions for opening
 * the dedicated editor, exporting (server-rendered), renaming, and deleting.
 *
 * The dedicated editors (plexiscribe.js / plexiscript.js / whiteboard.js)
 * remain the editing surface; this workspace is the product home around them
 * (metadata, export, lifecycle) so the app no longer jumps straight from a
 * list into a chat-modal editor.
 */

import {
  deleteArtifact,
  exportArtifact,
  getArtifact,
  updateArtifact,
} from '../../api/artifacts.js';

const SAFE_ICON = /^[a-z0-9-]+$/;

const APP_META = {
  plexiscribe: { label: 'PlexiScribe', icon: 'notebook', opener: 'openPlexiscribe', native: 'plexiscribe' },
  plexiscript: { label: 'PlexiScript', icon: 'code', opener: 'openPlexiscript', native: 'plexiscript' },
  plexiboard: { label: 'PlexiBoard', icon: 'chalkboard', opener: 'openWhiteboard', native: 'plexiboard' },
};

function icon(name, className = '') {
  const node = document.createElement('i');
  const safe = SAFE_ICON.test(String(name || '')) ? String(name) : 'file';
  node.className = `ph ph-${safe}${className ? ` ${className}` : ''}`;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = text;
  return node;
}

function toast(message, type = 'info') {
  if (typeof window.showToast === 'function') window.showToast(message, type);
}

function statusTone(status) {
  const tone = String(status || 'draft').toLowerCase();
  if (tone === 'completed' || tone === 'live' || tone === 'published') return 'success';
  if (tone === 'draft') return 'warning';
  if (tone === 'deleted' || tone === 'archived') return 'danger';
  return 'muted';
}

function formatDate(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  return new Date(num).toLocaleString();
}

function renderExportMenu(artifact, meta) {
  const formats = [
    { id: meta.native, label: 'Native' },
    { id: 'html', label: 'HTML' },
    { id: 'pdf', label: 'PDF' },
    { id: 'md', label: 'Markdown' },
    { id: 'txt', label: 'Text' },
    { id: 'odt', label: 'ODT' },
  ];
  const row = el('div', 'plexisuite-workspace-export');
  row.appendChild(el('span', 'plexisuite-workspace-label', 'Export:'));
  for (const format of formats) {
    const btn = el('button', 'btn btn-secondary btn-sm', format.label);
    btn.type = 'button';
    btn.addEventListener('click', async () => {
      const result = await exportArtifact(artifact.id, format.id);
      if (result?.error) {
        toast(`Export failed: ${result.error.message || 'request failed'}`, 'error');
        return;
      }
      toast(`Exported as ${format.label}`, 'success');
    });
    row.appendChild(btn);
  }
  return row;
}

/**
 * Mount a full-page workspace for an artifact-backed app.
 * @param {HTMLElement} container The suite ``#plexisuite-recent-grid`` host.
 * @param {Object} artifact Full artifact (from the authorized API).
 * @param {'plexiscribe'|'plexiscript'|'plexiboard'} appId
 * @param {Object} [opts]
 * @param {Function} [opts.onBack] Invoked when the user navigates back to the app home.
 */
export async function mountArtifactWorkspace(container, artifact, appId, opts = {}) {
  const meta = APP_META[appId];
  if (!container || !meta || !artifact || artifact.id == null) return;
  container.innerHTML = '';
  container.classList.add('plexisuite-domain-workspace', 'plexisuite-artifact-workspace');
  container.classList.remove('plexisuite-workspace-grid', 'plexisuite-domain-grid');

  // Header: back, icon + title, status badge.
  const header = el('div', 'plexisuite-workspace-heading');
  const back = el('button', 'btn btn-secondary');
  back.type = 'button';
  back.append(icon('arrow-left'));
  back.appendChild(document.createTextNode(' Back'));
  back.addEventListener('click', () => {
    if (typeof opts.onBack === 'function') opts.onBack();
  });
  header.appendChild(back);

  const headingCopy = el('div');
  const titleLine = el('div', 'plexisuite-workspace-title-line');
  const appChip = el('span', 'plexisuite-workspace-app-chip');
  appChip.appendChild(icon(meta.icon));
  appChip.appendChild(document.createTextNode(` ${meta.label}`));
  titleLine.appendChild(appChip);
  titleLine.appendChild(el('h3', '', artifact.title || 'Untitled'));
  headingCopy.appendChild(titleLine);
  headingCopy.appendChild(el('p', 'plexisuite-workspace-subtitle', artifact.summary || 'No summary.'));
  header.appendChild(headingCopy);

  const badge = el(
    'span',
    `plexisuite-status-badge is-${statusTone(artifact.status)}`,
    artifact.status || 'draft',
  );
  header.appendChild(badge);
  container.appendChild(header);

  // Actions: open editor, rename, delete.
  const actions = el('div', 'plexisuite-workspace-actions');
  const openBtn = el('button', 'btn btn-primary');
  openBtn.type = 'button';
  openBtn.append(icon(meta.opener === 'openPlexiscript' ? 'code' : meta.icon));
  openBtn.appendChild(document.createTextNode(` Open in ${meta.label}`));
  openBtn.addEventListener('click', () => {
    const opener = window[meta.opener];
    if (typeof opener !== 'function') {
      toast(`${meta.label} editor is still loading. Please try again.`, 'warning');
      return;
    }
    opener(artifact);
  });
  actions.appendChild(openBtn);

  const renameBtn = el('button', 'btn btn-secondary');
  renameBtn.type = 'button';
  renameBtn.append(icon('pencil-simple'));
  renameBtn.appendChild(document.createTextNode(' Rename'));
  renameBtn.addEventListener('click', async () => {
    const proposed = window.prompt('Rename this item:', artifact.title || '');
    if (!proposed || !proposed.trim()) return;
    const result = await updateArtifact(artifact.id, { title: proposed.trim() });
    if (result?.error) {
      toast(`Could not rename: ${result.error.message || 'request failed'}`, 'error');
      return;
    }
    artifact.title = proposed.trim();
    container.querySelector('.plexisuite-workspace-heading h3').textContent = proposed.trim();
    toast('Renamed', 'success');
  });
  actions.appendChild(renameBtn);

  const deleteBtn = el('button', 'btn btn-secondary plexisuite-danger');
  deleteBtn.type = 'button';
  deleteBtn.append(icon('trash'));
  deleteBtn.appendChild(document.createTextNode(' Delete'));
  deleteBtn.addEventListener('click', async () => {
    if (!window.confirm(`Delete "${artifact.title || 'Untitled'}"? This cannot be undone.`)) return;
    const result = await deleteArtifact(artifact.id);
    if (result?.error) {
      toast(`Could not delete: ${result.error.message || 'request failed'}`, 'error');
      return;
    }
    toast('Deleted', 'success');
    if (typeof opts.onBack === 'function') opts.onBack();
  });
  actions.appendChild(deleteBtn);
  container.appendChild(actions);

  // Metadata panel.
  const metaPanel = el('div', 'plexisuite-workspace-info');
  const fields = [
    ['Status', artifact.status || 'draft'],
    ['Type', meta.label],
    ['Created', formatDate(artifact.created_at) || '—'],
    ['Updated', formatDate(artifact.updated_at) || '—'],
    ['Author', artifact.author_id != null ? String(artifact.author_id) : '—'],
  ];
  const list = el('dl', 'plexisuite-workspace-meta');
  for (const [label, value] of fields) {
    const dt = el('dt', '', label);
    const dd = el('dd', '', value);
    list.append(dt, dd);
  }
  metaPanel.appendChild(list);
  container.appendChild(metaPanel);

  // Export (server-rendered formats).
  container.appendChild(renderExportMenu(artifact, meta));
}

/**
 * Fetch the full authorized artifact and mount its workspace.
 * @param {HTMLElement} container
 * @param {string|number} artifactId
 * @param {'plexiscribe'|'plexiscript'|'plexiboard'} appId
 * @param {Object} [opts]
 * @param {Function} [opts.onError]
 */
export async function openArtifactWorkspace(container, artifactId, appId, opts = {}) {
  if (container == null || artifactId == null) return;
  const result = await getArtifact(artifactId);
  if (result?.error) {
    if (typeof opts.onError === 'function') opts.onError(result.error);
    else toast(`Could not open artifact: ${result.error.message || 'unavailable'}`, 'error');
    return;
  }
  const artifact = result?.artifact || result?.data || result;
  if (!artifact || artifact.id == null) {
    if (typeof opts.onError === 'function') opts.onError({ message: 'Artifact not found' });
    else toast('Could not open artifact: not found', 'error');
    return;
  }
  await mountArtifactWorkspace(container, artifact, appId, opts);
}
