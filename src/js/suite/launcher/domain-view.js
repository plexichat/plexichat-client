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
    getStashItem,
    getStashItems,
} from '../../api/stash.js';

import {
    createSumWorkbookFromTemplate,
    downloadSumWorkbookFile,
    getSumWorkbook,
    getSumWorkbooks,
    pinSumWorkbook,
} from '../../api/sum.js';

import {
    mountSumWorkspace,
} from '../apps/plexisum/workspace.js';

import {
    mountStashWorkspace,
} from '../apps/plexistash/workspace.js';

import {
    openFilePickerUpload,
} from '../apps/plexistash/upload.js';

import {
    openStashViewer,
} from '../apps/plexistash/viewer.js';

import {
} from '../shared/artifact-workspace.js';

import {
    createStashCardPreview,
    createStashFileTypePreview,
    hydrateStashStorage,
    setStashViewMode,
    stashItemMetaLine,
    renderStashDashboard,
    STASH_HOME_SCOPES,
} from '../apps/plexistash/stash-home.js';

import {
    mountLocalPlexisum,
} from '../apps/plexisum/local-viewer.js';

import {
    artifactAppManifest,
} from '../apps/artifact-apps.js';

import {
    getSuiteAppManifest,
} from '../registry/app-manifests.js';

import {
} from '../shared/navigation.js';

import {
    ARTIFACT_DOMAIN_APPS,
    ARTIFACT_TEMPLATES,
    APP_HERO_COPY,
    RECENT_TITLES,
    appLabelFor,
    artifactIconForApp,
    artifactTypeForApp,
    statusTone,
} from '../launcher/catalog.js';

import {
    state,
} from '../launcher/state.js';

import {
    artifactScopeLabel,
    filterDomainItems,
    filterArtifactDomainItems,
} from '../launcher/filters.js';

import {
    elements,
    setContainerLoading,
    warmSumUniverChunk,
    setStatus,
    normalizeApps,
    createIcon,
    appAvailabilityLabel,
} from '../launcher/ui.js';


import {
    updateBreadcrumb,
    renderApps,
    renderRecent,
    setUniversalHomeVisible,
    renderJumpBackIn,
    renderUniversalFeeds,
    renderFeedFailure,
    sortStashItems,
    updateStashSelectionUi,
    runStashBulkAction,
    createStashCardMenu,
    clearStashSelection,
    resolveStashThumbnail,
} from '../launcher/home-view.js';

import {
} from '../shared/search.js';


export function renderDomainItems(appId, items, hasMore = false) {
    const { recentGrid } = elements();
    if (!recentGrid) return;
    recentGrid.classList.remove('plexisuite-workspace-grid', 'plexisuite-domain-grid', 'plexisuite-stash-home');
    recentGrid.innerHTML = '';
    let host = recentGrid;
    if (appId === 'plexistash') {
        recentGrid.classList.add('plexisuite-stash-home');
        recentGrid.classList.toggle('is-list', state.stashViewMode === 'list');
        const shell = renderStashDashboard({
            scopes: STASH_HOME_SCOPES,
            activeScope: state.stashFilter.scope === 'pinned' ? 'pinned' : state.stashFilter.scope,
            collections: state.stashCollections || [],
            activeCollectionId: state.stashFilter.collectionId,
            onSelectScope: (scope) => {
                state.stashFilter = { scope, pinned: false, collectionId: null, serverId: '' };
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            onSelectCollection: (collectionId) => {
                state.stashFilter = { scope: '', pinned: false, collectionId, serverId: '' };
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            onCreateCollection: () => void ctx.createStashCollectionFlow(),
            onUpload: () => openFilePickerUpload(),
            onNewLink: () => void ctx.openStashCreator({ initialType: 'link' }),
            onNewNote: () => void ctx.openStashCreator({ initialType: 'note' }),
            onNewFolder: () => void ctx.createStashCollectionFlow(),
            onRefresh: () => void loadDomainHome('plexistash', null, state.routeGeneration, null),
            viewMode: state.stashViewMode,
            onViewModeChange: (mode) => {
                state.stashViewMode = mode;
                setStashViewMode(mode);
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            sort: state.stashSort,
            onSortChange: (sort) => {
                state.stashSort = sort;
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            selectedCount: state.stashSelection.size,
            onBulkAction: (action) => void runStashBulkAction(action),
            onClearSelection: clearStashSelection,
        });
        shell.classList.toggle('is-list', state.stashViewMode === 'list');
        recentGrid.appendChild(shell);
        host = shell.querySelector('[data-stash-items]') || shell;
        void hydrateStashStorage(shell);
    }
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'plexistash-empty plexisuite-empty-state';
        empty.appendChild(createIcon(appId === 'plexistash' ? 'vault' : 'table'));
        const heading = document.createElement('strong');
        heading.textContent = appId === 'plexistash' ? 'No matching Stash items' : 'No matching workbooks';
        const detail = document.createElement('span');
        detail.textContent = appId === 'plexisum'
            ? 'Sum turns Plexichat conversations into collaborative spreadsheets. Create your first workbook to get started.'
            : 'Try a different search or create something new.';
        empty.append(heading, detail);
        if (appId === 'plexistash') {
            const upload = document.createElement('button');
            upload.type = 'button';
            upload.className = 'btn btn-primary';
            upload.append(createIcon('upload-simple'));
            upload.appendChild(document.createTextNode(' Upload files'));
            upload.addEventListener('click', () => openFilePickerUpload());
            empty.appendChild(upload);
        }
        if (appId === 'plexisum') {
            const actions = document.createElement('div');
            actions.className = 'plexisuite-empty-actions';
            const create = document.createElement('button');
            create.type = 'button';
            create.className = 'btn btn-primary';
            create.append(createIcon('plus'));
            create.appendChild(document.createTextNode(' Create workbook'));
            create.addEventListener('click', () => void ctx.createDomainItem('plexisum'));
            actions.appendChild(create);
            const openFile = document.createElement('button');
            openFile.type = 'button';
            openFile.className = 'btn btn-secondary';
            openFile.append(createIcon('folder-open'));
            openFile.appendChild(document.createTextNode(' Open .plexisum file'));
            openFile.addEventListener('click', () => void ctx.openLocalPlexisumFile());
            actions.appendChild(openFile);
            empty.appendChild(actions);
        }
        host.appendChild(empty);
        if (appId === 'plexisum') void renderLocalDrafts(recentGrid);
        updateStashSelectionUi();
        return;
    }
    const sorted = appId === 'plexistash' ? sortStashItems(items, state.stashSort) : items;
    for (const item of sorted) host.appendChild(renderDomainCard(item, appId));
    if (appId === 'plexisum') {
        const importRow = document.createElement('button');
        importRow.type = 'button';
        importRow.className = 'plexisuite-import-action';
        importRow.append(createIcon('folder-open'));
        importRow.appendChild(document.createTextNode(' Open a .plexisum file from this device'));
        importRow.addEventListener('click', () => void ctx.openLocalPlexisumFile());
        recentGrid.appendChild(importRow);
        void renderLocalDrafts(recentGrid);
    }
    if (hasMore) {
        const loadMore = document.createElement('button');
        loadMore.type = 'button';
        loadMore.className = 'btn btn-secondary plexisuite-load-more';
        loadMore.append(createIcon('arrow-down'));
        loadMore.appendChild(document.createTextNode(' Load more'));
        loadMore.addEventListener('click', () => {
            const q = elements().search?.value.trim().toLowerCase() || null;
            void loadDomainHome(appId, null, state.routeGeneration, q, true);
        });
        host.appendChild(loadMore);
    }
    updateStashSelectionUi();
}

export function renderDomainCard(item, appId) {
    const card = document.createElement('article');
    card.className = appId === 'plexistash'
        ? 'plexistash-file-card plexisuite-domain-card'
        : 'plexisuite-recent-card plexisuite-domain-card';
    card.dataset.itemId = item.id || '';

    if (appId === 'plexistash') {
        const itemId = String(item.id);
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'plexistash-select';
        checkbox.dataset.stashSelect = '';
        checkbox.dataset.itemId = itemId;
        checkbox.checked = state.stashSelection.has(itemId);
        checkbox.setAttribute('aria-label', `Select ${item.title || 'item'}`);
        checkbox.addEventListener('click', (event) => event.stopPropagation());
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) state.stashSelection.add(itemId);
            else state.stashSelection.delete(itemId);
            card.classList.toggle('is-selected', checkbox.checked);
            updateStashSelectionUi();
        });
        card.appendChild(checkbox);

        const primary = document.createElement('button');
        primary.type = 'button';
        primary.className = 'plexistash-file-main';
        primary.setAttribute('aria-label', `Preview ${item.title || 'untitled item'}`);
        const thumb = createStashCardPreview(item, resolveStashThumbnail)
            || createStashFileTypePreview(item);
        if (thumb) {
            primary.appendChild(thumb);
        } else {
            const icon = document.createElement('span');
            icon.className = 'plexistash-file-icon';
            icon.appendChild(createIcon(item.item_type === 'note'
                ? 'note'
                : item.item_type === 'link'
                    ? 'link'
                    : 'file'));
            primary.appendChild(icon);
        }
        const copy = document.createElement('span');
        copy.className = 'plexistash-file-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled';
        const detail = document.createElement('span');
        detail.textContent = stashItemMetaLine(item) || (item.scope === 'server' ? 'Shared' : 'Personal');
        copy.append(title, detail);
        primary.appendChild(copy);
        if (item.pinned) {
            const pinMark = document.createElement('span');
            pinMark.className = 'plexistash-file-pinned';
            pinMark.append(createIcon('push-pin'), document.createTextNode('Pinned'));
            primary.appendChild(pinMark);
        }
        primary.addEventListener('click', () => {
            openStashViewer(item, { onDetails: () => void ctx.openSuiteHome(appId, item) });
        });
        card.append(primary, createStashCardMenu(item, appId));
        return card;
    }

    const open = () => {
        void ctx.openSuiteHome(appId, item);
    };
    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'plexisuite-card-main';
    primary.setAttribute('aria-label', `Open ${item.title || 'untitled item'}`);

    const icon = document.createElement('span');
    icon.className = 'plexisuite-recent-icon';
    icon.appendChild(createIcon('table'));
    primary.appendChild(icon);

    const copy = document.createElement('span');
    copy.className = 'plexisuite-recent-copy';
    const title = document.createElement('strong');
    title.textContent = item.title || 'Untitled';
    const detail = document.createElement('span');
    detail.textContent = `Revision ${item.current_revision || 0}${item.scope === 'server' ? ' · shared' : ' · personal'}`;
    copy.append(title, detail);
    primary.appendChild(copy);
    primary.addEventListener('click', open);

    card.appendChild(primary);

    if (appId === 'plexisum') {
        // Pin/unpin floats the workbook to the top of the Sum home.
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'icon-btn plexisuite-card-action';
        pin.title = item.pinned ? 'Unpin workbook' : 'Pin workbook';
        pin.setAttribute('aria-label', pin.title);
        pin.appendChild(createIcon(item.pinned ? 'push-pin' : 'push-pin-simple'));
        pin.addEventListener('click', async () => {
            const result = await pinSumWorkbook(item.id, !item.pinned);
            if (result?.error) {
                window.showToast(`Could not update pin: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            await loadDomainHome(appId);
            window.showToast(item.pinned ? 'Workbook unpinned' : 'Workbook pinned', 'success');
        });
        card.appendChild(pin);
        // Large-workbook / indexing status chips (server-reported).
        const statuses = [];
        if (item.index_state && item.index_state !== 'none') {
            statuses.push({ key: item.index_state, label: item.index_state === 'indexed' ? 'Indexed' : 'Indexing' });
        }
        if (item.calculation_state && item.calculation_state !== 'none') {
            statuses.push({ key: item.calculation_state, label: item.calculation_state === 'calculated' ? 'Formulas' : 'Calculating' });
        }
        if (statuses.length) {
            const meta = document.createElement('div');
            meta.className = 'plexisuite-sum-meta';
            for (const status of statuses) {
                const chip = document.createElement('span');
                chip.className = `plexisuite-status-badge is-${status.key}`;
                chip.textContent = status.label;
                meta.appendChild(chip);
            }
            card.appendChild(meta);
        }
    }
    return card;
}

export function renderArtifactTemplates(appId, container) {
    const templates = ARTIFACT_TEMPLATES[appId];
    if (!templates?.length) return;
    const section = document.createElement('section');
    section.className = 'plexisuite-templates';
    section.setAttribute('aria-label', `${appLabelFor(appId)} templates`);

    const heading = document.createElement('div');
    heading.className = 'plexisuite-section-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'plexisuite-kicker';
    kicker.textContent = 'Templates';
    const title = document.createElement('h3');
    title.textContent = 'Start from a template';
    copy.append(kicker, title);
    heading.appendChild(copy);
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'plexisuite-template-grid';
    for (const template of templates) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-template-card';
        card.setAttribute('aria-label', `Create a ${template.title}`);
        card.append(createIcon(template.icon));
        const copyBlock = document.createElement('span');
        copyBlock.className = 'plexisuite-template-copy';
        const name = document.createElement('strong');
        name.textContent = template.title;
        const summary = document.createElement('span');
        summary.textContent = template.summary;
        copyBlock.append(name, summary);
        card.appendChild(copyBlock);
        card.addEventListener('click', () => void createFromTemplate(appId, template));
        grid.appendChild(card);
    }
    section.appendChild(grid);
    container.appendChild(section);
}

/**
 * Render the PlexiSum template row on the Sum home: server-flagged template
 * workbooks the user can instantiate copies from. Templates are fetched
 * through the same workbooks endpoint with ``template=true``.
 */
export async function renderSumTemplates(container) {
    if (!container) return;
    container.querySelectorAll('.plexisuite-sum-templates').forEach((el) => el.remove());
    const result = await getSumWorkbooks({ limit: 12, template: true });
    const templates = result?.error ? [] : (Array.isArray(result.items) ? result.items : []);
    if (!templates.length) return;
    const section = document.createElement('section');
    section.className = 'plexisuite-templates plexisuite-sum-templates';
    section.setAttribute('aria-label', 'Workbook templates');

    const heading = document.createElement('div');
    heading.className = 'plexisuite-section-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'plexisuite-kicker';
    kicker.textContent = 'Templates';
    const title = document.createElement('h3');
    title.textContent = 'Start from a template';
    copy.append(kicker, title);
    heading.appendChild(copy);
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'plexisuite-template-grid';
    for (const template of templates) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-template-card';
        card.setAttribute('aria-label', `Create a workbook from ${template.title}`);
        card.append(createIcon('table'));
        const copyBlock = document.createElement('span');
        copyBlock.className = 'plexisuite-template-copy';
        const name = document.createElement('strong');
        name.textContent = template.title;
        const summary = document.createElement('span');
        summary.textContent = `Revision ${template.current_revision || 0} · instantiate your own copy`;
        copyBlock.append(name, summary);
        card.appendChild(copyBlock);
        card.addEventListener('click', () => void createSumFromTemplate(template));
        grid.appendChild(card);
    }
    section.appendChild(grid);
    container.appendChild(section);
}

export async function createSumFromTemplate(template) {
    const proposed = template.title ? `${template.title} copy` : 'Untitled workbook';
    const title = window.prompt('Name your new workbook:', proposed);
    if (!title || !title.trim()) return;
    const { recentGrid } = elements();
    setContainerLoading(recentGrid, true, 'Creating workbook from template...');
    try {
        const result = await createSumWorkbookFromTemplate(template.id, { title: title.trim() });
        if (result?.error) {
            window.showToast(`Could not create workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast('Workbook created from template', 'success');
        ctx.updateHash('plexisum', result.id || null);
        await ctx.openSuiteHome('plexisum', result, false);
    } finally {
        setContainerLoading(recentGrid, false);
    }
}

export function renderArtifactDomainCard(item, appId) {
    const card = document.createElement('article');
    card.className = 'plexisuite-recent-card plexisuite-domain-card plexisuite-artifact-card';
    card.dataset.itemId = item.id || '';

    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'plexisuite-card-main';
    primary.setAttribute('aria-label', `Open ${item.title || 'untitled document'}`);
    primary.addEventListener('click', () => ctx.openAppHome(appId, item));

    const icon = document.createElement('span');
    icon.className = 'plexisuite-recent-icon';
    icon.appendChild(createIcon(artifactIconForApp(appId)));
    primary.appendChild(icon);

    const copy = document.createElement('span');
    copy.className = 'plexisuite-recent-copy';
    const title = document.createElement('strong');
    title.textContent = item.title || 'Untitled document';
    const summary = document.createElement('span');
    summary.textContent = item.summary || `${appLabelFor(appId)} · ${artifactScopeLabel(item)}`;
    copy.append(title, summary);
    primary.appendChild(copy);
    card.appendChild(primary);

    const meta = document.createElement('div');
    meta.className = 'plexisuite-artifact-meta';
    const status = document.createElement('span');
    status.className = `plexisuite-status-badge is-${statusTone(item.status)}`;
    status.textContent = item.status || 'draft';
    meta.appendChild(status);
    const updated = document.createElement('time');
    const updatedValue = Number(item.updatedAt || item.createdAt);
    if (Number.isFinite(updatedValue) && updatedValue > 0) {
        updated.dateTime = new Date(updatedValue).toISOString();
        updated.textContent = new Date(updatedValue).toLocaleDateString();
    }
    meta.appendChild(updated);
    card.appendChild(meta);
    return card;
}

// Render a real onboarding empty-state for an artifact-domain app: the app's
// tagline, feature list, and onboarding steps, plus a create CTA. When the
// user is searching, this degrades to a "no matches" notice instead.
export function buildArtifactOnboarding(appId, query) {
    const manifest = artifactAppManifest(appId);
    const empty = document.createElement('div');
    empty.className = 'plexisuite-empty-state plexisuite-onboarding';
    empty.appendChild(createIcon(manifest ? manifest.icon : artifactIconForApp(appId)));
    const heading = document.createElement('strong');
    heading.textContent = query
        ? 'No matching documents'
        : (manifest ? manifest.label : appLabelFor(appId)) + ' — welcome';
    empty.appendChild(heading);
    const detail = document.createElement('span');
    detail.textContent = query
        ? 'Try a different search or clear the search box.'
        : (manifest ? manifest.tagline : 'Create a new document or start from a template above.');
    empty.appendChild(detail);
    if (!query && manifest && manifest.features && manifest.features.length) {
        const features = document.createElement('ul');
        features.className = 'plexisuite-onboarding-features';
        manifest.features.forEach(function (feature) {
            const li = document.createElement('li');
            li.textContent = feature;
            features.appendChild(li);
        });
        empty.appendChild(features);
    }
    if (!query && manifest && manifest.onboardingSteps && manifest.onboardingSteps.length) {
        const steps = document.createElement('ol');
        steps.className = 'plexisuite-onboarding-steps';
        manifest.onboardingSteps.forEach(function (step) {
            const li = document.createElement('li');
            li.textContent = step;
            steps.appendChild(li);
        });
        empty.appendChild(steps);
    }
    if (!query) {
        const cta = document.createElement('button');
        cta.type = 'button';
        cta.className = 'btn btn-primary';
        cta.textContent = manifest ? manifest.createLabel : 'Create';
        cta.addEventListener('click', function () {
            const app = getSuiteAppManifest(appId);
            const createAction = app?.createAction;
            const editorCreators = {
                'create-plexiscribe': window.createPlexiscribe,
                'create-plexiscript': window.createPlexiscript,
                'create-plexiboard': window.createWhiteboard,
            };
            const creator = createAction && editorCreators[createAction];
            if (typeof creator === 'function') {
                creator();
            } else {
                window.showToast(`${manifest ? manifest.label : appId} editor is still loading. Please try again.`, 'warning');
            }
        });
        empty.appendChild(cta);
    }
    return empty;
}

export function renderArtifactDomainView(appId, items, query, hasMore = false, onLoadMore = null) {
    const { recentGrid } = elements();
    if (!recentGrid) return;
    recentGrid.classList.remove('plexisuite-workspace-grid');
    recentGrid.classList.add('plexisuite-domain-grid');
    recentGrid.innerHTML = '';
    if (!query) renderArtifactTemplates(appId, recentGrid);

    const list = document.createElement('div');
    list.className = 'plexisuite-artifact-list';
    list.setAttribute('aria-label', RECENT_TITLES[appId] || `${appLabelFor(appId)} documents`);

    if (!items.length) {
        const empty = buildArtifactOnboarding(appId, query);
        list.appendChild(empty);
    } else {
        for (const item of items) list.appendChild(renderArtifactDomainCard(item, appId));
    }
    recentGrid.appendChild(list);

    if (hasMore && !query) {
        const loadMore = document.createElement('button');
        loadMore.type = 'button';
        loadMore.className = 'btn btn-secondary plexisuite-load-more';
        loadMore.append(createIcon('arrow-down'));
        loadMore.appendChild(document.createTextNode(' Load more'));
        loadMore.addEventListener('click', () => {
            if (typeof onLoadMore === 'function') onLoadMore();
        });
        recentGrid.appendChild(loadMore);
    }
}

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
        renderDomainItems(appId, filterDomainItems(appId, items, activeQuery), state[bucket].hasMore);
        // Workbook templates ride along with the Sum home (the README home
        // contract lists them); they are server-flagged workbooks the user can
        // instantiate copies from.
        if (appId === 'plexisum' && !activeQuery) {
            void renderSumTemplates(recentGrid);
        }
        const label = appId === 'plexistash' ? 'item' : 'workbook';
        setStatus(recentStatus, `${items.length} of ${total} ${label}${total === 1 ? '' : 's'}`);
        if (selectedId) {
            recentGrid.querySelector(`[data-item-id="${CSS.escape(String(selectedId))}"]`)?.scrollIntoView({ block: 'nearest' });
            await loadDomainWorkspace(appId, selectedId, routeGeneration);
        }
    } catch (error) {
        if (!isCurrentRoute()) return;
        renderError(recentGrid, `Could not load ${appId}: ${error.message || 'request failed'}`, () => {
            void loadDomainHome(appId, selectedId, state.routeGeneration, query);
        });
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
        renderArtifactDomainView(
            appId,
            filterArtifactDomainItems(appId, items, query),
            query,
            state.artifactPages[appId].hasMore,
            () => void loadArtifactDomainHome(appId, null, state.routeGeneration, true),
        );
        setStatus(recentStatus, `${items.length} of ${total} document${total === 1 ? '' : 's'}`);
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
    const heading = document.createElement('h4');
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
            ? await getStashItem(objectId)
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

