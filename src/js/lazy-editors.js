/**
 * Lazy artifact-editor adapters.
 *
 * The four DOM-heavy editor modules used to be static imports of both
 * entry-main.js (chat + settings) and entry-suite.js. That placed the whole
 * editor graph -- including every @codemirror/* and @lezer/* package -- on the
 * critical path even for users who never open an artifact.
 *
 * This module publishes the same window globals synchronously, so bootstrap,
 * deep links and launcher create flows keep working, but fetches an editor
 * module only when one of its openers is actually called. Remote-op handlers
 * are inert until the owning editor has loaded: without a mounted editor there
 * is nothing to apply them to.
 *
 * The ArtifactPanel modal shell is fetched first: PlexiScript, PlexiScribe and
 * Whiteboard call window.ArtifactPanel.createPanel synchronously on open.
 */

import { loadArtifactPanel } from './lazy-artifact-panel.js';

const descriptors = {
  ArtifactEditor: {
    load: () => import('./artifact-editor.js').then((m) => m.ArtifactEditor),
    onDemand: ['open', 'openForAttachment'],
    wired: ['close', 'handleRemoteOp', 'handleRemoteSync', 'handleRemoteRejected'],
  },
  PlexiscriptManager: {
    load: () => import('./plexiscript.js').then((m) => m.PlexiscriptManager),
    onDemand: ['open', 'create'],
    wired: ['close', 'handleRemoteOp', 'handleRemoteSync'],
  },
  PlexiscribeManager: {
    load: () => import('./plexiscribe.js').then(() => window.PlexiscribeManager),
    onDemand: ['open', 'create'],
    wired: ['close', 'handleRemoteOp', 'handleRemoteSync'],
  },
  WhiteboardManager: {
    load: () => import('./whiteboard.js').then((m) => m.WhiteboardManager),
    onDemand: ['open', 'create'],
    wired: ['close', 'handleRemoteOp', 'handleRemoteSync'],
  },
};

const pending = new Map();
const ready = new Map();

function loadEditor(name) {
  if (!pending.has(name)) {
    const promise = Promise.resolve()
      // Ensure the real panel global exists before the editor chunk evaluates.
      .then(() => loadArtifactPanel())
      .then(() => descriptors[name].load())
      .then((manager) => {
        ready.set(name, manager);
        // The real init() re-publishes its globals and installs listeners that
        // were previously wired at bootstrap (e.g. PlexiScribe's find bar).
        if (manager && typeof manager.init === 'function') manager.init();
        return manager;
      })
      .catch((error) => {
        pending.delete(name); // retry after a transient chunk-load failure
        throw error;
      });
    pending.set(name, promise);
  }
  return pending.get(name);
}

function adapterFor(name) {
  const descriptor = descriptors[name];
  const adapter = {
    // Bootstrap calls init() eagerly; the globals below are already installed.
    init() {},
  };
  for (const method of descriptor.onDemand) {
    adapter[method] = (...args) => loadEditor(name).then((m) => m[method](...args));
  }
  for (const method of descriptor.wired) {
    adapter[method] = (...args) => {
      const manager = ready.get(name);
      return manager ? manager[method](...args) : undefined;
    };
  }
  return adapter;
}

function openerFor(name, method) {
  return (...args) => loadEditor(name).then((m) => m[method](...args));
}

// Published at module evaluation so bootstrap, deep links and launcher flows
// can read the globals before a single editor chunk has been fetched.
window.ArtifactEditor = adapterFor('ArtifactEditor');
window.PlexiscriptManager = adapterFor('PlexiscriptManager');
window.PlexiscribeManager = adapterFor('PlexiscribeManager');
window.WhiteboardManager = adapterFor('WhiteboardManager');

window.openArtifactEditor = openerFor('ArtifactEditor', 'open');
window.openArtifactEditorForAttachment = openerFor('ArtifactEditor', 'openForAttachment');
window.openPlexiscript = openerFor('PlexiscriptManager', 'open');
window.createPlexiscript = openerFor('PlexiscriptManager', 'create');
window.openPlexiscribe = openerFor('PlexiscribeManager', 'open');
window.createPlexiscribe = openerFor('PlexiscribeManager', 'create');
window.openWhiteboard = openerFor('WhiteboardManager', 'open');
window.createWhiteboard = openerFor('WhiteboardManager', 'create');
