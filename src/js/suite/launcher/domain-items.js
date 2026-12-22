import { clearStashSelection } from './home-view.js';
import { createStashCardMenu } from './home-view.js';
import { runStashBulkAction } from './home-view.js';
import { updateStashSelectionUi } from './home-view.js';
import { sortStashItems } from './home-view.js';
import { createIcon } from './ui.js';
import { setContainerLoading } from './ui.js';
import { elements } from './ui.js';
import { artifactScopeLabel } from './filters.js';
import { statusTone } from './catalog.js';
import { artifactIconForApp } from './catalog.js';
import { appLabelFor } from './catalog.js';
import { setLauncherViewMode } from './preferences.js';
import { setStashViewMode } from '../apps/plexistash/stash-home.js';
import { renderStashEmptyState } from '../apps/plexistash/empty-states.js';
import { renderSortControls } from './sort-controls.js';
import { getFilters, hasActiveFilters, matchesFilters, renderFilterBar, setFilters } from './filter-bar.js';
import {
    createFilterPresetStore,
    renderPresetBar,
} from './filter-presets.js';
import { readStorage, writeStorage } from '../../storage.js';
import { setHighlightedText } from './highlight.js';
import { attachInfiniteScroll, createScrollSentinel, paginate, renderPagination } from './pagination.js';
import { observeLazyThumbnail } from './lazy-media.js';
import { getMetadataCache, stashMetaSignature, cachedFormatDate } from './metadata-cache.js';
import { mountVirtualList } from './virtual-grid.js';
import {
    applyStoredOrder,
    attachDragReorder,
    readStoredOrder,
    reorderItems,
    writeStoredOrder,
} from './reorder.js';
import {
    applySelectionClick,
    getOrderedItemIds,
    getSelectionAnchor,
    isToggleModifier,
    setSelectionAnchor,
} from './selection.js';
import { addOpenInNewTab, buildCardUrl } from './open-tab.js';
// Item rendering for the domain apps: the generic list, the per-app cards, the
// artifact templates and onboarding, and the artifact domain view.

import { ctx } from './context.js';


import {
} from '../../api/suite.js';

import {
} from '../../api/artifacts.js';

import {
} from '../../api/stash.js';

import {
    createSumWorkbookFromTemplate,
    getSumWorkbooks,
    pinSumWorkbook,
} from '../../api/sum.js';

import {
} from '../apps/plexisum/workspace.js';

import {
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
    stashItemMetaLine,
    renderStashDashboard,
    STASH_HOME_SCOPES,
} from '../apps/plexistash/stash-home.js';

import {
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
    ARTIFACT_TEMPLATES,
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
    resolveStashThumbnail,
} from '../launcher/home-view.js';

import {
} from '../shared/search.js';

import {
    createFromTemplate,
    loadDomainHome,
    renderLocalDrafts,} from './domain-view.js';


// The shared search box holds the active query for both instant in-memory
// filtering and the debounced server search. Reuse it to mark matches on cards.
function cardQuery() {
    return elements().search?.value.trim() || '';
}

// Every card flavour gets the same deep link so a card can be opened in a new
// tab. buildCardUrl reuses the shared suite hash, keeping the destination in
// sync with in-place navigation; a missing id simply yields no affordance.
function attachCardOpenInNewTab(card, appId, item) {
    addOpenInNewTab(card, {
        url: buildCardUrl({ appId, itemId: item?.id }),
        title: item?.title || '',
    });
}

const ITEM_ORDER_KEY = 'plexisuite.launcher.itemOrder';
const COLLECTION_ORDER_KEY = 'plexisuite.launcher.collectionOrder';
const FILTER_PRESETS_KEY = 'plexisuite.launcher.filterPresets';

// Named filter snapshots are persisted with the guarded storage helpers and
// scoped per app. A throwing storage backend degrades to an empty preset list.
const presetStore = createFilterPresetStore({
    read: (appId) => readStorage(`${FILTER_PRESETS_KEY}.${appId}`, '[]'),
    write: (appId, value) => writeStorage(`${FILTER_PRESETS_KEY}.${appId}`, value),
});
let activePresetId = '';

function restoreStoredItemOrder(bucket) {
    const order = readStoredOrder(ITEM_ORDER_KEY);
    const list = Array.isArray(state[bucket].items) ? state[bucket].items : [];
    if (!order.length || !list.length) return;
    const byId = new Map(list.map((item) => [String(item.id), item]));
    const ordered = [];
    for (const id of order) {
        const item = byId.get(id);
        if (item) ordered.push(item);
    }
    for (const item of list) {
        if (!ordered.includes(item)) ordered.push(item);
    }
    state[bucket].items = ordered;
}

export function renderDomainItems(appId, items, hasMore = false, page = 0) {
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
                state.stashViewMode = setLauncherViewMode(mode);
                // The Stash app documents its view preference under its own key
                // (settings page and README both read it), so the launcher's
                // Stash surface must persist the same key.
                setStashViewMode(state.stashViewMode);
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
        // Collections can be reordered by dragging the sidebar entries; the
        // chosen order is remembered across renders via guarded storage.
        const collectionNav = shell.querySelector('.plexistash-collections');
        if (collectionNav) {
            applyStoredOrder(collectionNav, '[data-collection-id]', COLLECTION_ORDER_KEY, 'collectionId');
            attachDragReorder(collectionNav, {
                itemSelector: '[data-collection-id]',
                onReorder: (from, to, after) => {
                    const next = reorderItems(state.stashCollections || [], from, to);
                    if (!next) return;
                    state.stashCollections = next;
                    writeStoredOrder(COLLECTION_ORDER_KEY, next.map((c) => String(c.id)));
                },
            });
        }
        restoreStoredItemOrder('stash');
        // Launcher-owned visible controls above the item list: sort drives the
        // sortStashItems reducer, and the filter bar narrows the visible items.
        const sortBar = document.createElement('div');
        sortBar.className = 'plexisuite-sort-bar';
        sortBar.appendChild(renderSortControls({
            sort: state.stashSort,
            onChange: (sort) => {
                state.stashSort = sort;
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
        }));
        host.prepend(sortBar);

        const filterBar = renderFilterBar({
            filters: getFilters('plexistash'),
            collections: state.stashCollections || [],
            onChange: (filters) => {
                activePresetId = '';
                setFilters('plexistash', filters);
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
        });
        host.prepend(filterBar);

        // Saved presets apply a whole filter snapshot at once. Saving captures
        // every active predicate (owner/type/date/collection/pinned) together.
        const presets = presetStore.list();
        if (activePresetId && !presets.some((preset) => preset.id === activePresetId)) {
            activePresetId = '';
        }
        const presetBar = renderPresetBar({
            presets,
            activeId: activePresetId,
            onApply: (id) => {
                const preset = id ? presetStore.get(id) : null;
                activePresetId = preset ? preset.id : '';
                setFilters('plexistash', preset
                    ? preset.filters
                    : { owner: '', type: '', date: 'any', collection: '', pinned: false });
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            onSave: (name) => {
                const saved = presetStore.save(name, getFilters('plexistash'));
                activePresetId = saved.find((entry) => entry.name === name)?.id || activePresetId;
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            onDelete: (id) => {
                presetStore.remove(id);
                if (activePresetId === id) activePresetId = '';
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
        });
        host.prepend(presetBar);
        items = items.filter((item) => matchesFilters(item, getFilters('plexistash')));
    }
    if (!items.length) {
        if (appId === 'plexistash') {
            // The Stash home used to paint "No matching Stash items" even for
            // an empty vault, and always offered Upload -- even when a search,
            // a filter-bar predicate or a collection scope was what emptied
            // the list. Reuse the file manager's shared empty-state panel so
            // the copy and the action match the actual state; it is also a
            // role="status" region, so the result is announced.
            const search = elements().search;
            const query = String(search?.value || '').trim();
            const filtered = Boolean(query) ||
                hasActiveFilters(getFilters('plexistash')) ||
                Boolean(state.stashFilter?.collectionId) ||
                Boolean(state.stashFilter?.serverId) ||
                state.stashFilter?.scope === 'pinned';
            const empty = filtered
                ? renderStashEmptyState({
                    variant: 'no-results',
                    query,
                    onAction: () => {
                        setFilters('plexistash', {});
                        state.stashFilter = { scope: '', pinned: false, collectionId: null, serverId: '' };
                        if (search) search.value = '';
                        void loadDomainHome('plexistash', null, state.routeGeneration, null);
                    },
                })
                : renderStashEmptyState({
                    variant: 'no-items',
                    onAction: () => openFilePickerUpload(),
                });
            // The items host is the file manager's role=listbox, and a listbox
            // may only own options/groups. The placeholder is a status region
            // with a heading and a CTA button, so leaving it inside the
            // listbox lets assistive tech drop the announcement (and the
            // button) from the accessibility tree. There are no options to
            // own while the placeholder shows, so drop the listbox semantics
            // for this render; the next render with items rebinds them.
            if (typeof host.getAttribute === 'function' && host.getAttribute('role') === 'listbox') {
                host.removeAttribute('role');
                host.removeAttribute('aria-multiselectable');
            }
            host.appendChild(empty);
            updateStashSelectionUi();
            return;
        }
        const empty = document.createElement('div');
        empty.className = 'plexistash-empty plexisuite-empty-state';
        empty.appendChild(createIcon('table'));
        const heading = document.createElement('strong');
        heading.textContent = 'No matching workbooks';
        const detail = document.createElement('span');
        detail.textContent = appId === 'plexisum'
            ? 'Sum turns Plexichat conversations into collaborative spreadsheets. Create your first workbook to get started.'
            : 'Try a different search or create something new.';
        empty.append(heading, detail);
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
    // Bound how many cards a single render mounts. Page controls and an
    // IntersectionObserver sentinel expose the remaining items incrementally.
    const paged = paginate(sorted, page);
    paged.items.forEach((item, offset) => {
const card = renderDomainCard(item, appId);
if (card.getAttribute && card.getAttribute('role') === 'option') {
card.setAttribute('aria-setsize', String(paged.total));
card.setAttribute('aria-posinset', String(paged.start + offset + 1));
}
host.appendChild(card);
});
    if (paged.pageCount > 1) {
        host.appendChild(renderPagination({
            page: paged.page,
            pageCount: paged.pageCount,
            onPage: (next) => renderDomainItems(appId, items, hasMore, next),
        }));
        if (paged.page < paged.pageCount - 1) {
            const sentinel = createScrollSentinel();
            host.appendChild(sentinel);
            attachInfiniteScroll(sentinel, () => renderDomainItems(appId, items, hasMore, paged.page + 1));
        }
    }
    if (appId === 'plexistash' || appId === 'plexisum') {
        const bucket = appId === 'plexistash' ? 'stash' : 'sum';
        const itemSelector = '.plexisuite-domain-card[data-item-id]';
        const list = host.querySelector('.plexistash-items') || host;
        attachDragReorder(list, {
            itemSelector,
            onReorder: (from, to) => {
                const next = reorderItems(state[bucket].items, from, to);
                if (!next) return;
                state[bucket].items = next;
                if (appId === 'plexistash') {
                    writeStoredOrder(ITEM_ORDER_KEY, next.map((item) => String(item.id)));
                }
            },
        });
        if (appId === 'plexistash' && state.stashSort === 'modified') {
            applyStoredOrder(list, itemSelector, ITEM_ORDER_KEY);
        }
    }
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
        attachInfiniteScroll(loadMore, () => loadMore.click());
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
        // Cards are options of the file manager's role=listbox. Expose the
        // role so the selection state synced in updateStashSelectionUi is a
        // valid, announceable aria-selected on an option.
        card.setAttribute('role', 'option');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'plexistash-select';
        checkbox.dataset.stashSelect = '';
        checkbox.dataset.itemId = itemId;
        checkbox.checked = state.stashSelection.has(itemId);
        checkbox.setAttribute('aria-label', `Select ${item.title || 'item'}`);
        // Plain click selects one item, Ctrl/Cmd toggles membership, and
        // Shift selects the visible range from the previous anchor. Prevent the
        // native checkbox toggle so the reducer is the single source of truth
        // (updateStashSelectionUi syncs every checkbox from state afterwards).
        checkbox.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const container = checkbox.closest('[data-stash-items]')
                || checkbox.closest('.plexisuite-stash-home')
                || document;
            const result = applySelectionClick({
                itemId,
                orderedIds: getOrderedItemIds(container),
                selection: state.stashSelection,
                anchorId: getSelectionAnchor(container),
                shiftKey: event.shiftKey,
                toggleKey: isToggleModifier(event),
            });
            state.stashSelection = result.selection;
            setSelectionAnchor(container, result.anchor);
            updateStashSelectionUi();
        });
        const selectWrap = document.createElement('label');
        selectWrap.className = 'plexistash-select-wrap';
        selectWrap.appendChild(checkbox);
        card.appendChild(selectWrap);

        const primary = document.createElement('button');
        primary.type = 'button';
        primary.className = 'plexistash-file-main';
        primary.setAttribute('aria-label', `Preview ${item.title || 'untitled item'}`);
        // Build the thumbnail shell eagerly but defer the signed-URL redeem
        // and image decode until the card is near the viewport. File-type
        // badges are pure DOM, so only real media previews need the observer.
        const thumb = createStashCardPreview(item)
            || createStashFileTypePreview(item);
        if (thumb) {
            primary.appendChild(thumb);
            if (thumb.dataset.previewKind && thumb.dataset.previewKind !== 'file') {
                observeLazyThumbnail(thumb, item.id, resolveStashThumbnail);
            }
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
        setHighlightedText(title, item.title || 'Untitled', cardQuery());
        const detail = document.createElement('span');
        setHighlightedText(detail, getMetadataCache().get(`stash-meta:${item.id}`, stashMetaSignature(item), () => stashItemMetaLine(item)) || (item.scope === 'server' ? 'Shared' : 'Personal'), cardQuery());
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
        attachCardOpenInNewTab(card, appId, item);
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
    setHighlightedText(detail, `Revision ${item.current_revision || 0}${item.scope === 'server' ? ' · shared' : ' · personal'}`, cardQuery());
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
    attachCardOpenInNewTab(card, appId, item);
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
    setHighlightedText(title, item.title || 'Untitled document', cardQuery());
    const summary = document.createElement('span');
    setHighlightedText(summary, item.summary || `${appLabelFor(appId)} · ${artifactScopeLabel(item)}`, cardQuery());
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
        updated.textContent = cachedFormatDate(updatedValue, getMetadataCache());
    }
    meta.appendChild(updated);
    card.appendChild(meta);
    attachCardOpenInNewTab(card, appId, item);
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
    } else if (items.length > 60) {
        // Large document libraries are virtualized: only the visible window of
        // cards is mounted, bracketed by spacers that preserve scroll height.
        const viewport = document.createElement('div');
        viewport.className = 'plexisuite-artifact-viewport';
        viewport.setAttribute('tabindex', '0');
        viewport.setAttribute('role', 'region');
        viewport.setAttribute('aria-label', 'Artifact documents');
        list.appendChild(viewport);
        const estimatedColumns = Math.max(1, Math.floor((viewport.clientWidth || 900) / 220));
        mountVirtualList(viewport, items, (item) => renderArtifactDomainCard(item, appId), {
            columns: estimatedColumns,
            rowHeight: 132,
            maxNodes: 60,
        });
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

