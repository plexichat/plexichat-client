import { renderDomainItems } from './domain-items.js';
import { renderArtifactDomainView } from './domain-items.js';
import { renderFeedFailure } from './home-view.js';
import { renderUniversalFeeds } from './home-view.js';
import { renderJumpBackIn } from './home-view.js';
import { setUniversalHomeVisible } from './home-view.js';
import { renderRecent } from './home-view.js';
import { renderApps } from './home-view.js';
import { updateBreadcrumb } from './home-view.js';
import { appAvailabilityLabel } from './ui.js';
import { createIcon } from './ui.js';
import { normalizeApps } from './ui.js';
import { setStatus } from './ui.js';
import { warmSumUniverChunk } from './ui.js';
import { setContainerLoading } from './ui.js';
import { captureGridCardFocus } from './ui.js';
import { restoreGridCardFocus } from './ui.js';
import { elements } from './ui.js';
import { filterArtifactDomainItems } from './filters.js';
import { filterDomainItems } from './filters.js';
import { formatDomainResultStatus } from './filters.js';
import { getFilters, hasActiveFilters, matchesFilters } from './filter-bar.js';
import { artifactTypeForApp } from './catalog.js';
// Domain and app rendering: the Stash/Sum/artifact item lists and cards, the
// artifact templates and onboarding, app homes, workspace wiring, and the
// data loaders they share.

import { ctx } from './context.js';

import {
    getSuiteActivity,
    getSuiteApps,
    getSuitePinnedItems,
    getSuiteRecentItems,
    getSuiteSharedItems,
} from '../../api/suite.js';

import {
    createArtifact,
    getArtifacts,
} from '../../api/artifacts.js';

import {
    getStashCollections,
    getStashItemDeduped,
    getStashItems,
} from '../../api/stash.js';

import {
    downloadSumWorkbookFile,
    getSumWorkbook,
    getSumWorkbooks,
} from '../../api/sum.js';

import {
    mountSumWorkspace,
} from '../apps/plexisum/workspace.js';

import {
    mountStashWorkspace,
} from '../apps/plexistash/workspace.js';

import {
} from '../apps/plexistash/upload.js';

import {
} from '../apps/plexistash/viewer.js';

import {
} from '../shared/artifact-workspace.js';

import {
} from '../apps/plexistash/stash-home.js';

import {
    mountLocalPlexisum,
} from '../apps/plexisum/local-viewer.js';

import {
} from '../apps/artifact-apps.js';

import {
    getSuiteAppManifest,
} from '../registry/app-manifests.js';

import {
} from '../shared/navigation.js';

import {
    ARTIFACT_DOMAIN_APPS,
    APP_HERO_COPY,
    RECENT_TITLES,
} from '../launcher/catalog.js';

import {
    state,
} from '../launcher/state.js';

import {
} from '../launcher/filters.js';

import {
} from '../launcher/ui.js';


import {
} from '../launcher/home-view.js';

import {
} from '../shared/search.js';

import {
    renderSumTemplates,} from './domain-items.js';

export async function loadDomainHome(appId, selectedId = null, routeGeneration = state.routeGeneration, query = null, append = false) {
    const { recentGrid, recentStatus } = elements();
    const loadSeq = ++state.domainLoadSeq;
    const bucket = appId === 'plexistash' ? 'stash' : 'sum';
    const isCurrentRoute = () => (
        loadSeq === state.domainLoadSeq
        && routeGeneration === state.routeGeneration
        && state.activeAppId === appId
    );
    // ``append`` continues an already-rendered list; a fresh load starts from
    // the top. Both Stash and Sum paginate server-side via offset/limit so
    // large vaults/workspaces are not silently capped at the first page.
    const offset = append ? (Array.isArray(state[bucket].items) ? state[bucket].items.length : 0) : 0;
    const serverQuery = query || undefined;
    // A debounced search landing wipes and rebuilds every card, detaching
    // one the user Tabbed onto during the debounce/flight window and
    // dumping focus on <body>. Capture its item id (search landings only;
    // route/sort/filter loads keep their existing focus behavior) and
    // park focus on the search field that owns the grid; the success
    // branch restores it, error stays parked. Focus outside the grid is
    // never captured or stolen.
    const focusBeforeLanding = query !== null ? captureGridCardFocus(recentGrid) : null;
    if (focusBeforeLanding) elements().search?.focus?.();
    // The Stash owner filter is itself a debounced search input (200 ms in
    // filter-bar.js), but it lives INSIDE the grid the landing wipes: the
    // loading spinner detaches the very field being typed in and dumps
    // focus on <body>, so the next keystrokes go nowhere. Capture that
    // field before the wipe (self-identifying: only an owner-filter
    // keystroke burst can hold focus there) and restore it on the fresh
    // filter bar below; there is no surviving field to park on during the
    // flight, so the stranded-on-<body> check at landing is the guard.
    const activeBeforeLanding = (typeof document !== 'undefined') ? document.activeElement : null;
    const ownerInputBeforeLanding = appId === 'plexistash' && !focusBeforeLanding
        && !!activeBeforeLanding && activeBeforeLanding !== document.body
        && typeof recentGrid?.contains === 'function' && recentGrid.contains(activeBeforeLanding)
        && activeBeforeLanding.getAttribute?.('aria-label') === 'Filter by owner'
        && !!activeBeforeLanding.closest?.('.plexisuite-filter-bar');
    const parkStrandedOwnerFocus = () => {
        if (ownerInputBeforeLanding && document.activeElement === document.body) {
            elements().search?.focus?.();
        }
    };
    setContainerLoading(recentGrid, true, `Loading ${appId === 'plexistash' ? 'Stash' : 'Sum'}...`);
    try {
        if (appId === 'plexistash') {
            try {
                const collectionsResult = await getStashCollections();
                if (!collectionsResult?.error && Array.isArray(collectionsResult?.collections)) {
                    state.stashCollections = collectionsResult.collections;
                }
            } catch {
                state.stashCollections = [];
            }
        }
        const result = appId === 'plexistash'
            ? await getStashItems({
                  limit: 50,
                  offset,
                  search: serverQuery,
                  scope: state.stashFilter.scope,
                  pinned: state.stashFilter.scope === 'pinned' ? true : undefined,
                  collectionId: state.stashFilter.collectionId || '',
              })
            : await getSumWorkbooks({ limit: 50, offset, search: serverQuery });
        if (!isCurrentRoute()) return;
        if (result?.error) {
            renderError(recentGrid, result.error.message || `Could not load ${appId}`, () => {
                void loadDomainHome(appId, selectedId, state.routeGeneration, query);
            });
            // No fresh owner field exists on an error landing: park the
            // stranded focus on the launcher search field, never <body>.
            parkStrandedOwnerFocus();
            setStatus(recentStatus, 'Unavailable', 'alert');
            return;
        }
        const fetched = Array.isArray(result?.items) ? result.items : [];
        const items = append && Array.isArray(state[bucket].items)
            ? state[bucket].items.concat(fetched)
            : fetched;
        const total = Number(result?.total ?? items.length);
        state[bucket] = { items, total, hasMore: offset + fetched.length < total };
        // A non-null ``query`` means the server already filtered by title;
        // otherwise fall back to the search box (which may hold a stale query
        // on retry/refresh). Either way the in-memory filter stays a cheap
        // no-op on the server-filtered result set.
        const activeQuery = query !== null
            ? String(query || '').trim().toLowerCase()
            : (elements().search?.value.trim().toLowerCase() || '');
        const filteredItems = filterDomainItems(appId, items, activeQuery);
        renderDomainItems(appId, filteredItems, state[bucket].hasMore);
        // Only while focus is still parked on the field: focus the user
        // moved elsewhere during the flight is theirs.
        if (focusBeforeLanding && document.activeElement === elements().search) {
            restoreGridCardFocus(recentGrid, focusBeforeLanding);
        }
        // Owner-filter landing: only while focus is still stranded on
        // <body> (the wipe detached the field). Focus the user moved to a
        // live control during the flight is theirs and is never stolen.
        // The caret returns to the end of the restored field so continued
        // typing appends to the filter text the landing kept.
        if (ownerInputBeforeLanding && document.activeElement === document.body) {
            const freshOwner = recentGrid.querySelector(
                '.plexisuite-filter-bar input[aria-label="Filter by owner"]',
            );
            if (freshOwner && typeof freshOwner.focus === 'function') {
                freshOwner.focus();
                try {
                    const caret = String(freshOwner.value || '').length;
                    freshOwner.setSelectionRange?.(caret, caret);
                } catch {
                    // A field that rejects selection ranges keeps plain focus.
                }
            } else {
                parkStrandedOwnerFocus();
            }
        }
        // Workbook templates ride along with the Sum home (the README home
        // contract lists them); they are server-flagged workbooks the user can
        // instantiate copies from.
        if (appId === 'plexisum' && !activeQuery) {
            void renderSumTemplates(recentGrid);
        }
        const label = appId === 'plexistash' ? 'item' : 'workbook';
        // The status announces the list actually shown, not the loaded page:
        // the Stash filter bar narrows the list further inside
        // renderDomainItems, so mirror that predicate (and its active state)
        // for the count instead of reporting every loaded item as matching.
        const stashFilters = appId === 'plexistash' ? getFilters('plexistash') : null;
        const visibleItems = stashFilters
            ? filteredItems.filter((item) => matchesFilters(item, stashFilters))
            : filteredItems;
        setStatus(recentStatus, formatDomainResultStatus({
            visibleCount: visibleItems.length,
            loadedCount: items.length,
            total,
            label,
            filtered: Boolean(activeQuery) || (stashFilters ? hasActiveFilters(stashFilters) : false),
        }));
        if (selectedId) {
            recentGrid.querySelector(`[data-item-id="${CSS.escape(String(selectedId))}"]`)?.scrollIntoView({ block: 'nearest' });
            await loadDomainWorkspace(appId, selectedId, routeGeneration);
        }
    } catch (error) {
        if (!isCurrentRoute()) return;
        renderError(recentGrid, `Could not load ${appId}: ${error.message || 'request failed'}`, () => {
            void loadDomainHome(appId, selectedId, state.routeGeneration, query);
        });
        parkStrandedOwnerFocus();
        setStatus(recentStatus, 'Unavailable', 'alert');
    } finally {
        if (isCurrentRoute()) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

export async function loadArtifactDomainHome(appId, selectedId = null, routeGeneration = state.routeGeneration, append = false) {
    const { recentGrid, recentStatus } = elements();
    const loadSeq = ++state.domainLoadSeq;
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    const type = artifactTypeForApp(appId);
    const pageState = state.artifactPages[appId]
        || (state.artifactPages[appId] = { offset: 0, total: 0, hasMore: false });
    const isCurrentRoute = () => (
        loadSeq === state.domainLoadSeq
        && routeGeneration === state.routeGeneration
        && state.activeAppId === appId
    );
    // ``append`` continues an already-rendered list; a fresh load starts from
    // the top. Artifact-domain apps paginate server-side via offset/limit so
    // large document/code/board libraries are not silently capped at one page.
    const offset = append ? pageState.offset : 0;
    setContainerLoading(recentGrid, true, `Loading ${app?.label || appId} documents...`);
    try {
        const result = await getArtifacts({
            artifact_type: type,
            limit: 100,
            offset,
            sort_by: 'updated_at',
            sort_order: 'desc',
            // The Scribe/Script/Board libraries only render metadata cards;
            // open via a full single-artifact GET. Skip the (up to 1 MB)
            // payload so listing hundreds of documents stays cheap.
            include_payload: false,
        });
        if (!isCurrentRoute()) return;
        if (result?.error) throw new Error(result.error.message || `Could not load ${app?.label || appId}`);
        const fetched = Array.isArray(result?.items) ? result.items : [];
        const items = append && Array.isArray(state.artifactItems[appId])
            ? state.artifactItems[appId].concat(fetched)
            : fetched;
        const total = Number(result?.total ?? items.length);
        state.artifactItems[appId] = items;
        state.artifactPages[appId] = {
            offset: offset + fetched.length,
            total,
            hasMore: offset + fetched.length < total,
        };
        const query = elements().search?.value.trim().toLowerCase() || '';
        const visibleItems = filterArtifactDomainItems(appId, items, query);
        renderArtifactDomainView(
            appId,
            visibleItems,
            query,
            state.artifactPages[appId].hasMore,
            () => void loadArtifactDomainHome(appId, null, state.routeGeneration, true),
        );
        // Announce the filtered count actually rendered: a no-match search
        // must not announce every loaded document as if it were showing.
        setStatus(recentStatus, formatDomainResultStatus({
            visibleCount: visibleItems.length,
            loadedCount: items.length,
            total,
            label: 'document',
            filtered: Boolean(query),
        }));
        if (selectedId) {
            recentGrid.querySelector(`[data-item-id="${CSS.escape(String(selectedId))}"]`)?.scrollIntoView({ block: 'nearest' });
        }
    } catch {
        if (!isCurrentRoute()) return;
        // Graceful degradation: fall back to the universal recent projections
        // for this app when the listing endpoint is unreachable, and surface a
        // retryable notice instead of a hard failure.
        const fallback = state.recent.filter(
            (item) => item.appId === appId || item.artifactType === type,
        );
        renderArtifactDomainView(appId, fallback, '');
        const notice = document.createElement('div');
        notice.className = 'plexisuite-inline-notice';
        notice.setAttribute('role', 'status');
        notice.append(createIcon('warning-circle'));
        const message = document.createElement('span');
        message.textContent = `Could not load ${app?.label || appId} documents. Showing recent items only.`;
        notice.appendChild(message);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary btn-sm';
        retry.textContent = 'Retry';
        retry.addEventListener('click', () => {
            void loadArtifactDomainHome(appId, selectedId, state.routeGeneration);
        });
        notice.appendChild(retry);
        recentGrid.appendChild(notice);
        setStatus(recentStatus, 'Limited view', 'alert');
    } finally {
        if (isCurrentRoute()) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

export async function createFromTemplate(appId, template) {
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;
    const body = {
        artifact_type: template.artifactType,
        title: template.title,
        summary: template.summary,
        status: app.id === 'plexiboard' ? 'live' : 'completed',
        payload: template.buildPayload(),
    };
    try {
        const result = await createArtifact(body);
        if (result?.error) {
            window.showToast(`Could not create from template: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const created = result?.artifact || result?.data || result;
        const itemId = created?.id;
        window.showToast(`${template.title} created`, 'success');
        ctx.updateHash(appId, itemId || null);
        await ctx.openSuiteHome(appId, created || { id: itemId }, false);
    } catch (error) {
        window.showToast(`Could not create from template: ${error.message || 'request failed'}`, 'error');
    }
}

export function renderAppHome(appId, selectedItem = null, routeGeneration = state.routeGeneration) {
    const { hero, title, subtitle, recentTitle, recentStatus, createButton } = elements();
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;

    ctx.setWorkspaceMode(false);
    state.activeAppId = appId;
    updateBreadcrumb([{ label: app.label }]);
    setUniversalHomeVisible(false);
    title.textContent = app.label;
    subtitle.textContent = app.id === 'plexichat'
        ? 'The communication core for every PlexiSuite workspace.'
        : `${app.label} uses Plexichat identity, permissions, storage, and collaboration.`;
    recentTitle.textContent = selectedItem
        ? 'Selected work'
        : (RECENT_TITLES[appId] || `Recent ${app.label} work`);
    setStatus(recentStatus, appAvailabilityLabel(app));
    createButton?.querySelector('span')?.replaceChildren(document.createTextNode(app.id === 'plexichat' ? 'Open chat' : 'New'));

    if (hero) {
        hero.innerHTML = '';
        hero.appendChild(createIcon(app.icon, 'plexisuite-hero-icon'));
        const copy = document.createElement('div');
        const heroCopy = APP_HERO_COPY[appId];
        const eyebrow = document.createElement('p');
        eyebrow.className = 'plexisuite-kicker';
        eyebrow.textContent = heroCopy?.kicker || 'App home';
        const heading = document.createElement('h2');
        heading.textContent = app.label;
        const detail = document.createElement('p');
        detail.textContent = selectedItem
            ? `You selected ${selectedItem.title || 'an item'}. Open it to edit, export, rename, or share.`
            : (heroCopy?.detail || 'A focused home for recent, pinned, shared, and newly created work.');
        copy.append(eyebrow, heading, detail);
        hero.appendChild(copy);
    }

    if (appId === 'plexistash' || appId === 'plexisum') {
        // A deep link into a plexisum workbook (or a direct open from a
        // recent/shared card) heads straight to the workspace. Warm the lazy
        // Univer chunk immediately — not idle-deferred — so the engine boot
        // overlaps the domain-home fetch that follows.
        if (appId === 'plexisum') warmSumUniverChunk({ immediate: true });
        void loadDomainHome(appId, selectedItem?.id || null, routeGeneration);
        return;
    }

    if (ARTIFACT_DOMAIN_APPS.includes(appId)) {
        if (selectedItem?.id) {
            // A deep link / direct open heads straight to the full-page
            // workspace (metadata, export, rename, delete) rather than the
            // chat-modal editor.
            void ctx.openArtifactWorkspace(app, selectedItem, routeGeneration);
            return;
        }
        void loadArtifactDomainHome(appId, null, routeGeneration);
        return;
    }

    const recent = state.recent.filter((item) => item.appId === appId || app.artifactTypes?.includes(item.artifactType));
    renderRecent(selectedItem ? [selectedItem, ...recent.filter((item) => item.id !== selectedItem.id)] : recent);
}

export function renderUniversalHome() {
    const { hero, title, subtitle, recentTitle, recentStatus, createButton } = elements();
    ctx.setWorkspaceMode(false);
    state.activeAppId = null;
    updateBreadcrumb([]);
    setUniversalHomeVisible(true);
    renderJumpBackIn();
    title.textContent = 'PlexiSuite';
    subtitle.textContent = 'Your apps, artifacts, and shared work in one place.';
    recentTitle.textContent = 'Recent work';
    setStatus(recentStatus, state.recent.length ? `${state.recent.length} recent item${state.recent.length === 1 ? '' : 's'}` : 'Ready to explore');
    createButton?.querySelector('span')?.replaceChildren(document.createTextNode('New'));
    renderUniversalFeeds();
    if (hero) {
        hero.innerHTML = '';
        hero.appendChild(createIcon('sparkle', 'plexisuite-hero-icon'));
        const copy = document.createElement('div');
        const eyebrow = document.createElement('p');
        eyebrow.className = 'plexisuite-kicker';
        eyebrow.textContent = 'One core, many focused apps';
        const heading = document.createElement('h2');
        heading.textContent = 'Move from conversation to creation.';
        const detail = document.createElement('p');
        detail.textContent = 'Plexichat stays at the centre while every PlexiSuite app gets its own home and workflow.';
        copy.append(eyebrow, heading, detail);
        hero.appendChild(copy);
    }
    renderRecent();
}

export function renderError(container, message, retry) {
    if (!container) return;
    container.innerHTML = '';
    const error = document.createElement('div');
    error.className = 'plexisuite-inline-error';
    error.setAttribute('role', 'alert');
    error.appendChild(createIcon('warning-circle'));
    const copy = document.createElement('span');
    copy.textContent = message;
    error.appendChild(copy);
    if (typeof retry === 'function') {
        const retryButton = document.createElement('button');
        retryButton.type = 'button';
        retryButton.className = 'btn btn-secondary btn-sm';
        retryButton.textContent = 'Retry';
        retryButton.addEventListener('click', retry);
        error.appendChild(retryButton);
    }
    container.appendChild(error);
}

export function renderWorkspaceLoading(message) {
    const { recentGrid } = elements();
    setContainerLoading(recentGrid, true, message);
}

export function renderDomainWorkspace(appId, item) {
    const { recentGrid, recentTitle, recentStatus } = elements();
    if (!recentGrid || !item) return;
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    // Workspace mode: the shell stops being a scrollable page and becomes a
    // fixed viewport-height column (the workspace fills the remaining space).
    // Scoped to PlexiSum — the spreadsheet canvas needs a real definite
    // container. PlexiStash and the generic fallback workspace are content
    // panels that must keep the page's scroll behavior (a fixed-height
    // shell with overflow:hidden would clip their longer content).
    ctx.setWorkspaceMode(appId === 'plexisum');

    if (appId === 'plexisum') {
        // Real bounded-viewport grid workspace: the renderer adapter mounts
        // here with operation capture, revision tracking, CSV, sharing, and
        // range permissions — all backed by the Sum domain.
        if (!Array.isArray(item.sheets) || !item.sheets.length) {
            // A workbook must always carry at least one sheet. Surface an
            // explicit error instead of falling through to the generic
            // Stash-styled fallback surface (wrong labels + wrong affordances).
            renderError(recentGrid, 'This workbook has no sheets and could not be opened.', () => {
                void loadDomainWorkspace(appId, item.id, state.routeGeneration);
            });
            recentTitle.textContent = 'Workbook workspace';
            setStatus(recentStatus, 'Unavailable', 'alert');
            return;
        }
        recentTitle.textContent = 'Workbook workspace';
        setStatus(recentStatus, 'Loaded');
        mountSumWorkspace(recentGrid, item, {
            onBack: () => void ctx.openSuiteHome('plexisum'),
        });
        return;
    }

    if (appId === 'plexistash') {
        // Real Stash item workspace: metadata, tags, note editing, versions,
        // sharing, and permission-checked downloads — all backed by the Stash
        // domain. Binary previews/downloads stay ticket-gated.
        recentTitle.textContent = 'Item workspace';
        setStatus(recentStatus, 'Loaded');
        mountStashWorkspace(recentGrid, item, {
            onBack: () => void ctx.openSuiteHome('plexistash'),
        });
        return;
    }

    const workspace = document.createElement('section');
    workspace.className = 'plexisuite-domain-workspace';
    workspace.setAttribute('aria-label', 'PlexiStash workspace');

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary';
    back.append(createIcon('arrow-left'));
    back.appendChild(document.createTextNode(' Back to app home'));
    back.addEventListener('click', () => {
        void ctx.openSuiteHome(appId);
    });
    workspace.appendChild(back);

    const heading = document.createElement('div');
    heading.className = 'plexisuite-workspace-heading';
    const icon = createIcon('vault', 'plexisuite-hero-icon');
    const copy = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = item.title || 'Untitled item';
    const detail = document.createElement('p');
    detail.textContent = `${item.item_type || 'item'} · ${item.scope || 'personal'}${item.pinned ? ' · pinned' : ''}`;
    copy.append(title, detail);
    heading.append(icon, copy);
    workspace.appendChild(heading);

    const info = document.createElement('div');
    info.className = 'plexisuite-workspace-info';
    const description = document.createElement('p');
    description.textContent = item.description || 'This item is ready for preview, sharing, and version-aware editing.';
    info.appendChild(description);
    if (Array.isArray(item.tags) && item.tags.length) {
        const tags = document.createElement('p');
        tags.textContent = `Tags: ${item.tags.join(', ')}`;
        info.appendChild(tags);
    }
    const notice = document.createElement('p');
    notice.className = 'plexisuite-workspace-notice';
    notice.textContent = 'Binary previews and downloads remain permission-checked by the Stash backend.';
    info.appendChild(notice);
    workspace.appendChild(info);
    recentGrid.appendChild(workspace);
    recentTitle.textContent = 'Item workspace';
    setStatus(recentStatus, 'Loaded');
}

export function base64ToBytes(base64) {
    const binary = atob(String(base64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/**
 * Prompt to merge a pending linked draft when the workbook is opened live.
 *
 * After a reconnect, the live copy is already on screen; if the same workbook
 * still has an unsynced linked draft, surface a banner offering to merge the
 * offline edits (or review/discard them). Best-effort — a storage failure
 * must never break the live workspace.
 */
export async function maybePromptForLinkedDraft(workbook) {
    try {
        const { recentGrid } = elements();
        if (!recentGrid) return;
        const { getDraft } = await import('../apps/plexisum/local-drafts.js');
        const { renderMergePrompt, shouldPromptForDraft } = await import('../apps/plexisum/merge-prompt.js');
        const draft = await getDraft(workbook.id);
        if (!shouldPromptForDraft(draft)) return;
        if (!recentGrid.isConnected || recentGrid.querySelector('.plexisuite-merge-prompt')) return;
        const prompt = renderMergePrompt({
            draft,
            onMerge: () => {
                prompt.remove();
                void openLocalDraft(workbook.id, { autoSync: true });
            },
            onReview: () => {
                prompt.remove();
                void openLocalDraft(workbook.id);
            },
            onDiscard: async () => {
                prompt.remove();
                const { removeDraft } = await import('../apps/plexisum/local-drafts.js');
                await removeDraft(workbook.id).catch(() => {});
                window.showToast('Pending local edits discarded', 'success');
            },
        });
        // Prepend, never append: in workspace mode #plexisuite-recent-grid is
        // a flex column whose workspace child (flex: 1 1 0) consumes all the
        // space, so an appended prompt is squeezed behind the sheet canvas and
        // its buttons become unclickable. Prepending keeps it above the
        // workspace, fully interactive.
        recentGrid.prepend(prompt);
    } catch {
        // The prompt is an enhancement; the live workspace already rendered.
    }
}

/** Best-effort: refresh the offline cache with the workbook's current file. */
export async function cacheSumWorkbookFile(workbook) {
    try {
        const { getCachedWorkbook, putCachedWorkbook } = await import('../apps/plexisum/local-cache.js');
        const currentRevision = Number(workbook.current_revision) || 0;
        const cached = await getCachedWorkbook(workbook.id);
        // Skip the full-file download when the cached copy is already current,
        // so every live open does not re-download a large workbook over the
        // wire for a cache that already holds this exact revision.
        if (cached && Number(cached.revision) >= currentRevision) return;
        const file = await downloadSumWorkbookFile(workbook.id);
        if (file?.error || !file?.content) return;
        const bytes = base64ToBytes(file.content);
        await putCachedWorkbook(
            workbook.id,
            currentRevision,
            workbook.title || 'Untitled workbook',
            bytes,
        );
    } catch (error) {
        console.warn('[PlexiSum] offline cache refresh failed:', error);
    }
}

/** Cold-open a workbook from the offline cache when the server is unreachable. */
export async function openCachedWorkbookOffline(objectId) {
    const { getCachedWorkbook } = await import('../apps/plexisum/local-cache.js');
    const cached = await getCachedWorkbook(objectId);
    if (!cached || !cached.bytes) return false;
    const { getDraft } = await import('../apps/plexisum/local-drafts.js');
    const draft = await getDraft(objectId);
    const { openLocalWorkbook } = await import('../apps/plexisum/local-file.js');
    // A linked draft holds the user's un-synced edits plus the original
    // baseline; restore it so the edits survive the reload and stay mergeable.
    const handle = draft?.bytes
        ? await openLocalWorkbook(draft.bytes, {
            title: cached.title,
            baseline: draft.baseline ?? cached.bytes,
        })
        : await openLocalWorkbook(cached.bytes, { title: cached.title });
    const { recentGrid, recentTitle, recentStatus } = elements();
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    ctx.setWorkspaceMode(true);
    recentTitle.textContent = draft?.bytes ? 'Workbook (offline copy · unsynced edits)' : 'Workbook (offline copy)';
    setStatus(recentStatus, 'Opened from offline cache', 'alert');
    mountLocalPlexisum(recentGrid, {
        handle,
        filename: `${cached.title || 'workbook'}.plexisum`,
        onUpload: null,
        onBack: () => void ctx.openSuiteHome('plexisum'),
        onResyncFromServer: () => ctx.resyncWorkbookFromServer(handle.workbook.id, handle.workbook.title),
    });
    return true;
}

/** Reopen a recoverable local draft in the local viewer (no server). */
export async function openLocalDraft(id, { autoSync = false } = {}) {
    const { getDraft } = await import('../apps/plexisum/local-drafts.js');
    const draft = await getDraft(id);
    if (!draft || !draft.bytes) return;
    const { openLocalWorkbook } = await import('../apps/plexisum/local-file.js');
    const handle = await openLocalWorkbook(draft.bytes, {
        title: draft.title,
        baseline: draft.baseline ?? undefined,
    });
    const { recentGrid, recentTitle, recentStatus } = elements();
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    ctx.setWorkspaceMode(true);
    recentTitle.textContent = draft.linked ? 'Workbook (local draft)' : 'Local draft';
    setStatus(recentStatus, 'Local draft', 'alert');
    mountLocalPlexisum(recentGrid, {
        handle,
        filename: `${draft.title || 'workbook'}.plexisum`,
        onUpload: null,
        onBack: () => void ctx.openSuiteHome('plexisum'),
        onResyncFromServer: () => ctx.resyncWorkbookFromServer(handle.workbook.id, handle.workbook.title),
        autoSyncOnce: autoSync && draft.linked,
    });
}

/** Render the recoverable local drafts block on the PlexiSum home. */
export async function renderLocalDrafts(grid) {
    let drafts;
    try {
        const { listDrafts } = await import('../apps/plexisum/local-drafts.js');
        drafts = await listDrafts();
    } catch {
        return;
    }
    if (!Array.isArray(drafts) || !drafts.length) return;
    if (!grid || !grid.isConnected) return;

    const section = document.createElement('section');
    section.className = 'plexisuite-local-drafts';
    section.setAttribute('aria-label', 'Local drafts');
    const heading = document.createElement('h3');
    heading.textContent = 'Local drafts';
    section.appendChild(heading);

    const list = document.createElement('ul');
    for (const draft of drafts) {
        const row = document.createElement('li');
        const label = document.createElement('span');
        label.className = 'plexisuite-local-draft-label';
        label.textContent = `${draft.title || 'Untitled workbook'}${draft.linked ? ' · linked' : ' · local only'}`;
        const reopen = document.createElement('button');
        reopen.type = 'button';
        reopen.className = 'btn btn-secondary btn-sm';
        reopen.textContent = 'Reopen';
        reopen.addEventListener('click', () => void openLocalDraft(draft.id));
        const discard = document.createElement('button');
        discard.type = 'button';
        discard.className = 'btn btn-secondary btn-sm';
        discard.textContent = 'Discard';
        discard.addEventListener('click', async () => {
            const { removeDraft } = await import('../apps/plexisum/local-drafts.js');
            await removeDraft(draft.id).catch(() => {});
            row.remove();
            if (!list.children.length) section.remove();
        });
        row.append(label, reopen, discard);
        list.appendChild(row);
    }
    section.appendChild(list);
    grid.appendChild(section);
}

export async function loadDomainWorkspace(appId, objectId, routeGeneration = state.routeGeneration) {
    const { recentGrid } = elements();
    const isCurrentRoute = () => (
        routeGeneration === state.routeGeneration
        && state.activeAppId === appId
    );
    if (!isCurrentRoute()) return;
    renderWorkspaceLoading(`Loading ${appId === 'plexistash' ? 'Stash item' : 'workbook'}...`);
    try {
        const result = appId === 'plexistash'
            ? await getStashItemDeduped({ itemId: objectId })
            : await getSumWorkbook(objectId);
        if (!isCurrentRoute()) return;
        if (result?.error) {
            if (appId === 'plexisum' && isCurrentRoute()) {
                try {
                    if (await openCachedWorkbookOffline(objectId)) return;
                } catch {
                    // fall through to the inline error below
                }
            }
            renderError(recentGrid, result.error.message || 'Workspace unavailable', () => {
                void loadDomainWorkspace(appId, objectId, state.routeGeneration);
            });
            return;
        }
        const item = result?.item || result?.workbook || result;
        if (!item || typeof item !== 'object' || !item.id) {
            renderError(recentGrid, 'Workspace unavailable: the item was not found.', () => {
                void loadDomainWorkspace(appId, objectId, state.routeGeneration);
            });
            return;
        }
        if (isCurrentRoute()) renderDomainWorkspace(appId, item);
        // Warm the offline cache after a successful live load (non-blocking).
        if (appId === 'plexisum') {
            void cacheSumWorkbookFile(item);
            // A linked draft (edits made offline) that is still pending prompts
            // the user to merge it now that the server is reachable again.
            if (isCurrentRoute()) void maybePromptForLinkedDraft(item);
        }
    } catch (error) {
        if (!isCurrentRoute()) return;
        if (appId === 'plexisum') {
            try {
                if (await openCachedWorkbookOffline(objectId)) return;
            } catch {
                // fall through to the inline error below
            }
        }
        renderError(recentGrid, error.message || 'Workspace unavailable', () => {
            void loadDomainWorkspace(appId, objectId, state.routeGeneration);
        });
    } finally {
        if (isCurrentRoute()) recentGrid?.setAttribute('aria-busy', 'false');
    }
}

export async function loadSuiteData() {
    if (window.PLEXICHAT_API_READY) await window.PLEXICHAT_API_READY;
    const { appGrid, recentGrid, appStatus, recentStatus } = elements();
    setContainerLoading(appGrid, true, 'Loading PlexiSuite apps...');
    setStatus(appStatus, 'Loading PlexiSuite apps...');
    setContainerLoading(recentGrid, true, 'Loading recent work...');
    setStatus(recentStatus, 'Loading recent work...');
    const feedUi = elements();
    const feedLoads = [
        [feedUi.pinnedGrid, feedUi.pinnedStatus, 'Loading pinned items...'],
        [feedUi.sharedGrid, feedUi.sharedStatus, 'Loading shared items...'],
        [feedUi.activityGrid, feedUi.activityStatus, 'Loading activity...'],
    ];
    feedLoads.forEach(([grid, status, message]) => {
        setContainerLoading(grid, true, message);
        setStatus(status, message);
    });

    const settledResults = await Promise.allSettled([
        getSuiteApps(),
        getSuiteRecentItems(),
        getSuitePinnedItems(),
        getSuiteSharedItems(),
        getSuiteActivity(),
    ]);
    const resultAt = (index, message) => settledResults[index].status === 'fulfilled'
        ? settledResults[index].value
        : { error: { message } };
    const appsResult = resultAt(0, 'App catalog request failed');
    const recentResult = resultAt(1, 'Recent work request failed');
    const pinnedResult = resultAt(2, 'Pinned items request failed');
    const sharedResult = resultAt(3, 'Shared items request failed');
    const activityResult = resultAt(4, 'Activity request failed');

    if (appsResult?.error) {
        state.apps = normalizeApps([], true);
        renderApps();
        window.showToast('Using the local PlexiSuite app catalog while the server is unavailable.', 'warning');
    } else {
        state.apps = normalizeApps(appsResult?.apps);
        renderApps();
    }
    // Prefetch the lazy Univer chunk during idle time (now that the app
    // catalog is known, gate on PlexiSum being openable) so the first
    // workbook open never waits on the code-split chunk.
    warmSumUniverChunk();
    setContainerLoading(appGrid, false);
    appGrid?.setAttribute('aria-busy', 'false');
    setStatus(appStatus, appsResult?.error ? 'Using local app catalog' : 'PlexiSuite apps ready');

    if (recentResult?.error) {
        state.recent = [];
        if (!state.activeAppId) {
            renderError(recentGrid, 'Recent work is unavailable right now. Your app catalog is still available.', () => {
                void loadSuiteData();
            });
        }
        setStatus(recentStatus, 'Recent work unavailable', 'status');
    } else {
        state.recent = Array.isArray(recentResult?.items) ? recentResult.items : [];
        // Keep data loading separate from route rendering. A deep-linked app
        // may already be active while these requests settle; rendering the
        // universal home here would overwrite that destination.
        if (!state.activeAppId) renderUniversalHome();
    }
    const feedResults = [
        ['pinned', pinnedResult, feedUi.pinnedGrid, feedUi.pinnedStatus, 'Pinned items are unavailable right now.'],
        ['shared', sharedResult, feedUi.sharedGrid, feedUi.sharedStatus, 'Shared items are unavailable right now.'],
        ['activity', activityResult, feedUi.activityGrid, feedUi.activityStatus, 'Activity is unavailable right now.'],
    ];
    for (const [name, result, grid, status, message] of feedResults) {
        if (result?.error) {
            state.feeds[name] = [];
            renderFeedFailure(grid, status, message, () => {
                void loadSuiteData();
            });
        } else {
            state.feeds[name] = Array.isArray(result?.items) ? result.items : [];
        }
        setContainerLoading(grid, false);
        grid?.setAttribute('aria-busy', 'false');
    }
    setContainerLoading(recentGrid, false);
    recentGrid?.setAttribute('aria-busy', 'false');
    if (!state.activeAppId) renderUniversalFeeds();
    state.initialized = true;
}

