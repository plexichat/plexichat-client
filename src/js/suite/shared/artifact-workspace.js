/**
 * Shared artifact workspace surface.
 *
 * PlexiScribe, PlexiScript, and PlexiBoard are all backed by the same artifact
 * domain (type ``plexiscribe`` / ``plexiscript`` / ``whiteboard``). This module
 * renders a full-page workspace inside the PlexiSuite shell for any of them:
 * a compact header (breadcrumb/back, title, status badge, rename/delete/export)
 * and the dedicated editor embedded inline below it. The dedicated editors
 * (plexiscribe.js / plexiscript.js / whiteboard.js) remain the editing surface;
 * embedding them here promotes each app from "list + modal" to a true full-page
 * application.
 */

import {
  deleteArtifact,
  exportArtifact,
  getArtifact,
  resolveArtifactCanDelete,
  updateArtifact,
} from '../../api/artifacts.js';
import { renderWorkspaceHeader } from './workspace-header.js';
import '../../../css/features/suite-workspace-fixes.css';

const APP_META = {
  plexiscribe: { label: 'Scribe', fullLabel: 'Plexiscribe', icon: 'notebook', opener: 'openPlexiscribe', native: 'plexiscribe', modalId: 'plexiscribe-modal', settingsPath: '/settings#plexiscribe' },
  plexiscript: { label: 'Script', fullLabel: 'Plexiscript', icon: 'code', opener: 'openPlexiscript', native: 'plexiscript', modalId: 'plexiscript-modal', settingsPath: '/settings#plexiscript' },
  plexiboard: { label: 'Board', fullLabel: 'Plexiboard', icon: 'chalkboard', opener: 'openWhiteboard', native: 'plexiboard', modalId: 'whiteboard-modal', settingsPath: '/settings#whiteboard' },
};

function statusTone(status) {
  const tone = String(status || 'draft').toLowerCase();
  if (tone === 'completed' || tone === 'live' || tone === 'published') return 'success';
  if (tone === 'draft') return 'warning';
  if (tone === 'deleted' || tone === 'archived') return 'danger';
  return 'muted';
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

const EXPORT_FORMAT_SUFFIXES = [
  { id: 'html', label: 'HTML' },
  { id: 'pdf', label: 'PDF' },
  { id: 'md', label: 'Markdown' },
  { id: 'txt', label: 'Text' },
  { id: 'odt', label: 'ODT' },
];

/** Export formats for an app: its native type plus the shared conversions. */
function exportFormatsFor(meta) {
  return [{ id: meta.native, label: 'Native' }, ...EXPORT_FORMAT_SUFFIXES];
}

/**
 * Tear down a dedicated editor embedded in a Suite workspace before navigating
 * away. Delegates to the editor's own close handler (flush snapshot, stop
 * timers, unsubscribe) via the shared ArtifactPanel lifecycle.
 */
function closeEmbeddedEditor(modalId) {
  const panel = window.ArtifactPanel;
  if (panel && typeof panel.closePanel === 'function') {
    try {
      panel.closePanel(modalId);
    } catch {
      // The editor may not be mounted yet; nothing to close.
    }
  }
}

/**
 * Resolve an editor opener, waiting briefly for the adapters to register.
 *
 * The opener globals (``window.openPlexiscribe`` and friends) are installed by
 * the editor managers' ``init()``, which the chat bootstrap runs after boot.
 * A suite deep link (``#app=plexiscribe&artifact=…``) mounts its workspace
 * during module evaluation, so a one-shot lookup races the bootstrap and the
 * workspace used to render "editor is still loading" permanently. Poll for a
 * short window instead of giving up on the first frame.
 *
 * @param {string} name Window global that opens the editor.
 * @param {number} [timeoutMs] How long to wait for the adapter.
 * @param {Function} [isStale] Returns true once the host left the DOM.
 * @returns {Promise<Function|null>} The opener, or null if it never appears.
 */
async function resolveOpener(name, timeoutMs = 30000, isStale = null) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const opener = window[name];
    if (typeof opener === 'function') return opener;
    if (Date.now() >= deadline) return null;
    if (typeof isStale === 'function' && isStale()) return null;
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  }
}

/**
 * Reveal the editor panel that the dedicated opener just mounted (or re-homed)
 * inside ``host``.
 *
 * The ArtifactPanel API can leave an embedded panel carrying the ``hidden``
 * class: a panel record created earlier as a floating chat modal is created
 * with ``hidden``, and only some code paths (the re-home branch, openPanel)
 * clear it. The suite workspace must never show a blank editor host, so after
 * mounting we explicitly reopen the panel via the shared lifecycle and — as a
 * belt-and-braces guard for any path that bypasses it — strip ``hidden`` from
 * whatever panel element actually landed in the host.
 */
function revealEmbeddedEditor(host, modalId) {
  const unhide = () => {
    const api = window.ArtifactPanel;
    if (api && typeof api.openPanel === 'function' && modalId && document.getElementById(modalId)) {
      try {
        api.openPanel(modalId);
      } catch {
        // Lifecycle failure must not break the DOM-level fallback below.
      }
    }
    host.querySelectorAll('.artifact-panel').forEach((panel) => {
      if (panel.classList.contains('hidden')) {
        panel.classList.remove('hidden');
        panel.removeAttribute('aria-hidden');
        panel.setAttribute('aria-hidden', 'false');
      }
    });
  };
  unhide();
  // Run again after layout: openers that rebuild/replace the panel on the
  // next frame (or that were waiting on lazy module imports) settle by then.
  requestAnimationFrame(unhide);
}

/**
 * Mount a full-page workspace for an artifact-backed app.
 *
 * The dedicated editor (Scribe/Script/Board) is embedded inline below a compact
 * header, so these apps are true full-page surfaces — not a metadata page that
 * opens a floating chat modal. Rename/delete/export live in the header, leaving
 * the entire remaining viewport to the editor.
 *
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

  // Header (shared renderer): back, icon + title, status badge, and lifecycle
  // actions. Export is ONE "Export ▾" dropdown instead of a button row.
  // M42: the header Delete action is subject to the same permission gate as
  // the chat detail modal — viewers without a delete grant must not see it.
  // resolveArtifactCanDelete is canonical (api/artifacts.js): server
  // my_permissions.can_delete when present, otherwise a String() author
  // match; can_edit never implies delete.
  const canDeleteWorkspace = resolveArtifactCanDelete(
    artifact,
    (typeof window !== 'undefined' && window.AppState?.currentUser) || null,
  );
  const header = renderWorkspaceHeader({
    title: artifact.title || 'Untitled',
    subtitle: artifact.summary || 'No summary.',
    icon: meta.icon,
    chipLabel: meta.label,
    badge: { text: artifact.status || 'draft', tone: statusTone(artifact.status) },
    onBack: () => {
      closeEmbeddedEditor(meta.modalId);
      if (typeof opts.onBack === 'function') opts.onBack();
    },
    actions: [
      {
        label: 'Settings',
        icon: 'gear-six',
        onClick: () => { window.location.href = meta.settingsPath; },
      },
      {
        label: 'Rename',
        icon: 'pencil-simple',
        onClick: async () => {
          const proposed = window.prompt('Rename this item:', artifact.title || '');
          if (!proposed || !proposed.trim()) return;
          const result = await updateArtifact(artifact.id, { title: proposed.trim() });
          if (result?.error) {
            toast(`Could not rename: ${result.error.message || 'request failed'}`, 'error');
            return;
          }
          artifact.title = proposed.trim();
          titleEl.textContent = proposed.trim();
          toast('Renamed', 'success');
        },
      },
      // renderWorkspaceHeader renders every entry in `actions` unconditionally,
      // so the Delete entry itself must be omitted when the gate denies it.
      ...(canDeleteWorkspace
        ? [
            {
              label: 'Delete',
              icon: 'trash',
              className: 'plexisuite-danger',
              onClick: async () => {
                if (!window.confirm(`Delete "${artifact.title || 'Untitled'}"? This cannot be undone.`)) return;
                const result = await deleteArtifact(artifact.id);
                if (result?.error) {
                  toast(`Could not delete: ${result.error.message || 'request failed'}`, 'error');
                  return;
                }
                toast('Deleted', 'success');
                closeEmbeddedEditor(meta.modalId);
                if (typeof opts.onBack === 'function') opts.onBack();
              },
            },
          ]
        : []),
    ],
    exports: exportFormatsFor(meta),
    onExport: async (format) => {
      const result = await exportArtifact(artifact.id, format.id);
      if (result?.error) {
        toast(`Export failed: ${result.error.message || 'request failed'}`, 'error');
        return;
      }
      toast(`Exported as ${format.label}`, 'success');
    },
  });
  // Keep a live reference so Rename can update the rendered title in place.
  const titleEl = header.querySelector('.plexisuite-workspace-title-line h3');
  container.appendChild(header);

  // Editor host: embed the dedicated editor inline so the app behaves like a
  // full-page application rather than a modal over a metadata page.
  const editorHost = el('div', 'plexisuite-artifact-editor-host');
  container.appendChild(editorHost);

  // The adapters register from the chat bootstrap, whose timing relative to
  // this deep-linked mount depends on module evaluation order. Keep the notice
  // on screen and mount as soon as the opener exists, rather than deciding on
  // the first frame that the editor will never arrive.
  const notice = el(
    'p',
    'plexisuite-workspace-notice',
    `${meta.label} editor is still loading. Please try again in a moment.`,
  );
  const immediate = window[meta.opener];
  if (typeof immediate === 'function') {
    notice.remove();
    immediate(artifact, { attachTo: editorHost });
    revealEmbeddedEditor(editorHost, meta.modalId);
    return;
  }
  editorHost.appendChild(notice);
  const opener = await resolveOpener(meta.opener, 30000, () => !document.contains(editorHost));
  if (typeof opener !== 'function') return;
  notice.remove();
  opener(artifact, { attachTo: editorHost });
  revealEmbeddedEditor(editorHost, meta.modalId);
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
