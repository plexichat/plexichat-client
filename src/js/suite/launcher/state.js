// Suite launcher state and the shared search debounce gate.

import { createDebounceGate } from '../shared/search.js';
import { getStashViewMode } from '../apps/plexistash/stash-home.js';

export const initialSuiteHash = typeof window !== 'undefined'
    ? (window.PLEXISUITE_INITIAL_HASH || window.location.hash)
    : '';


// Apps whose homes are backed by the artifact listing endpoint. Each of these
// has its own document list, templates, search, and legacy modal editor
// adapter (window.openPlexiscribe / openPlexiscript / openWhiteboard).
export const state = {
    apps: [],
    recent: [],
    feeds: { pinned: [], shared: [], activity: [] },
    activeAppId: null,
    initialized: false,
    stash: { items: [], total: 0, hasMore: false },
    // Stash persists its grid/list choice under its own key; the launcher
    // renders that same surface and must start from it.
    stashViewMode: getStashViewMode(),
    stashSort: 'modified',
    stashSelection: new Set(),
    stashFilter: { scope: '', pinned: false, collectionId: null, serverId: '' },
    stashCollections: [],
    sum: { items: [], total: 0, hasMore: false },
    artifactItems: { plexiscribe: [], plexiscript: [], plexiboard: [] },
    artifactPages: {
        plexiscribe: { offset: 0, total: 0, hasMore: false },
        plexiscript: { offset: 0, total: 0, hasMore: false },
        plexiboard: { offset: 0, total: 0, hasMore: false },
    },
    domainLoadSeq: 0,
    suiteDataPromise: null,
    routeGeneration: 0,
    searchRequestSeq: 0,
    switcherPreviousFocus: null,
};

// Keystroke debouncing for the shared suite search box (one implementation
// from src/js/suite/shared/search.js, previously re-implemented per branch).
export const searchGate = createDebounceGate();

