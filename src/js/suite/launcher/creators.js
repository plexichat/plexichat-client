import { setWorkspaceMode } from './shell.js';
import { openSuiteHome } from './router.js';
import { bytesToBase64 } from './local-files.js';
import { renderArtifactDomainView } from './domain-items.js';
import { renderDomainItems } from './domain-items.js';
import { renderRecent } from './home-view.js';
import { isAppOpenable } from './ui.js';
import { createIcon } from './ui.js';
import { setStatus } from './ui.js';
import { setContainerLoading } from './ui.js';
import { cancelSearchDebounce } from './ui.js';
import { elements } from './ui.js';
import { filterArtifactDomainItems } from './filters.js';
// Creation flows: opening an artifact workspace, the Stash collection and item
// creators, and the Stash creator dialog.

import { ctx } from './context.js';

import {
    searchSuite,
} from '../../api/suite.js';

import {
    getArtifact,
} from '../../api/artifacts.js';

import {
    createStashCollection,
    createStashItem,
    getStashCollections,
    uploadStashFile,
} from '../../api/stash.js';

import {
    createSumWorkbook,
    downloadSumWorkbookFile,
} from '../../api/sum.js';

import {
} from '../apps/plexisum/workspace.js';

import {
} from '../apps/plexistash/workspace.js';

import {
} from '../apps/plexistash/upload.js';

import {
} from '../apps/plexistash/viewer.js';

import {
    mountArtifactWorkspace,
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
    currentChatContext,
    parseSuiteHash,
    suiteHash,
    suiteHomeHash,
} from '../shared/navigation.js';

import {
    ARTIFACT_DOMAIN_APPS,
    DOMAIN_SEARCH_APPS,
} from './catalog.js';

import {
    initialSuiteHash,
    state,
    searchGate,
} from './state.js';

import {
} from './filters.js';

import {
} from './ui.js';


import {
} from './home-view.js';

import {
    loadDomainHome,
    renderAppHome,
    renderUniversalHome,
    renderError,
    base64ToBytes,
    loadSuiteData,
} from './domain-view.js';

import {
    filterByText,
} from '../shared/search.js';

import {
    readFileAsBytes,} from './local-files.js';
import {
    resolveSuiteCreator,} from './router.js';
import {
    updateHash,} from './shell.js';

export async function openArtifactWorkspace(app, item, routeGeneration = state.routeGeneration) {
    const artifactId = item?.id;
    const { recentGrid, recentTitle, recentStatus } = elements();
    const isCurrentRoute = () => routeGeneration === state.routeGeneration
        && state.activeAppId === app.id;
    if (!isCurrentRoute()) return;
    if (!artifactId) {
        window.showToast(`This ${app.label} item has no artifact id.`, 'error');
        return;
    }

    // Launcher projections intentionally omit payload and permission-sensitive
    // fields. Always resolve the full artifact through the authorized API
    // before rendering a workspace. Invalidate any in-flight list load so it
    // cannot overwrite the workspace with the list once it resolves.
    state.domainLoadSeq += 1;
    setContainerLoading(recentGrid, true, `Loading ${app.label}...`);
    const result = await getArtifact(artifactId);
    if (!isCurrentRoute()) return;
    if (result?.error) {
        window.showToast(`Could not open ${app.label}: ${result.error.message || 'artifact unavailable'}`, 'error');
        return;
    }

    const artifact = result?.artifact || result?.data || result;
    if (!artifact || artifact.id == null) {
        window.showToast(`Could not open ${app.label}: artifact not found.`, 'error');
        return;
    }

    setContainerLoading(recentGrid, false);
    recentGrid?.setAttribute('aria-busy', 'false');
    // Scribe/Script/Board are full-page workspaces now: give them the same
    // fixed-height, fill-the-viewport shell that PlexiSum uses, so the embedded
    // editor occupies the remaining space instead of scrolling inline.
    setWorkspaceMode(true);
    recentTitle.textContent = `${app.label} workspace`;
    setStatus(recentStatus, 'Loaded');
    await mountArtifactWorkspace(recentGrid, artifact, app.id, {
        onBack: () => void openSuiteHome(app.id),
    });
}

/**
 * Minimal "new collection" flow for PlexiStash: prompt for a name and create
 * a personal collection, then refresh the home so it appears in the sidebar.
 */
export async function createStashCollectionFlow() {
    const name = (window.prompt('Name your new collection:') || '').trim();
    if (!name) return;
    try {
        const result = await createStashCollection({ name, scope: 'personal' });
        if (result?.error) {
            window.showToast(`Could not create collection: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast('Collection created', 'success');
        void loadDomainHome('plexistash', null, state.routeGeneration, null);
    } catch (err) {
        console.error('Failed to create collection:', err);
        window.showToast('Could not create collection', 'error');
    }
}

export async function createDomainItem(appId) {
    if (appId === 'plexistash') {
        await openStashCreator();
        return;
    }
    // Scribe/Script/Board each route to their own editor creation flow (the
    // same handlers their home empty-state CTAs use) — never to a Sum workbook.
    if (ARTIFACT_DOMAIN_APPS.includes(appId)) {
        const app = getSuiteAppManifest(appId);
        const creator = resolveSuiteCreator(app?.createAction);
        if (typeof creator === 'function') {
            creator();
        } else {
            window.showToast(`${app?.label || appId} editor is still loading. Please try again.`, 'warning');
        }
        return;
    }
    // PlexiSum: create a workbook through the Sum domain API.
    const result = await createSumWorkbook({ title: 'Untitled workbook', scope: 'personal' });
    if (result?.error) {
        window.showToast(`Could not create workbook: ${result.error.message || 'request failed'}`, 'error');
        return;
    }
    updateHash('plexisum', result?.id || null);
    void openSuiteHome('plexisum', result, false);
    window.showToast('Workbook created', 'success');
}

/**
 * Creator dialog for PlexiStash items — the single creation surface for the
 * app. Supports note / link / shortcut creation and file upload; entry points
 * (the action-row buttons, "+ New") open it with ``initialType`` pre-selected
 * or unfiltered, but all share this one form and submit logic.
 *
 * @param {{initialType?: 'note'|'link'|'shortcut'|'file'}} [options]
 */
export async function openStashCreator({ initialType = null } = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'plexisuite-dialog-overlay';
    const dialog = document.createElement('div');
    dialog.className = 'plexisuite-dialog plexistash-creator';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'Create Stash item');
    dialog.innerHTML = `
        <h3>New Stash item</h3>
        <label class="plexisuite-field">
            <span>Type</span>
            <select class="form-input" data-field="type">
                <option value="note">Note</option>
                <option value="link">Link</option>
                <option value="shortcut">Shortcut</option>
                <option value="file">File upload</option>
            </select>
        </label>
        <label class="plexisuite-field">
            <span>Title</span>
            <input type="text" class="form-input" data-field="title" maxlength="500" placeholder="Item title" aria-describedby="plexistash-creator-error" />
        </label>
        <label class="plexisuite-field" data-only="link">
            <span>URL</span>
            <input type="url" class="form-input" data-field="url" placeholder="https://..." aria-describedby="plexistash-creator-error" />
        </label>
        <label class="plexisuite-field" data-only="shortcut">
            <span>Target item id</span>
            <input type="text" class="form-input" data-field="target" placeholder="Stash item id" aria-describedby="plexistash-creator-error" />
        </label>
        <label class="plexisuite-field">
            <span>Collection</span>
            <select class="form-input" data-field="collection">
                <option value="">— No collection —</option>
            </select>
        </label>
        <div class="plexisuite-field" data-only="file">
            <span>File</span>
            <input type="file" class="form-input" data-field="file" aria-describedby="plexistash-creator-error" />
        </div>
        <p id="plexistash-creator-error" class="plexisuite-dialog-error" role="alert"></p>
        <div class="plexisuite-dialog-actions">
            <button type="button" class="btn btn-secondary" data-choice="cancel">Cancel</button>
            <button type="button" class="btn btn-primary" data-choice="create">Create</button>
        </div>
    `;
    const errorEl = dialog.querySelector('.plexisuite-dialog-error');
    const typeSel = dialog.querySelector('[data-field="type"]');
    const collectionSel = dialog.querySelector('[data-field="collection"]');

    const syncVisibility = () => {
        const type = typeSel.value;
        dialog.querySelectorAll('[data-only]').forEach((el) => {
            el.style.display = el.getAttribute('data-only') === type ? '' : 'none';
        });
    };
    typeSel.addEventListener('change', syncVisibility);
    if (initialType) {
        // Entry points pre-filter the dialog to their type (Upload → file,
        // New link → link, New note → note).
        typeSel.value = initialType;
    }
    syncVisibility();

    // Populate collections (best-effort; ignored on failure).
    try {
        const collections = await getStashCollections();
        const list = Array.isArray(collections?.items) ? collections.items : [];
        for (const collection of list) {
            const option = document.createElement('option');
            option.value = String(collection.id);
            option.textContent = collection.name;
            collectionSel.appendChild(option);
        }
    } catch {
        /* collections are optional */
    }

    const close = () => overlay.remove();
    const clearFieldError = (field) => field?.removeAttribute('aria-invalid');
    dialog.querySelectorAll('[data-field]').forEach((field) => {
        field.addEventListener('input', () => clearFieldError(field));
        field.addEventListener('change', () => clearFieldError(field));
    });
    const fail = (message, field) => {
        errorEl.textContent = message;
        if (field) {
            field.setAttribute('aria-invalid', 'true');
            field.focus();
        }
    };

    dialog.querySelector('[data-choice="cancel"]').addEventListener('click', close);
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
    });
    dialog.querySelector('[data-choice="create"]').addEventListener('click', async () => {
        errorEl.textContent = '';
        dialog.querySelectorAll('[data-field]').forEach((field) => clearFieldError(field));
        const type = typeSel.value;
        const title = dialog.querySelector('[data-field="title"]').value.trim();
        const collectionId = collectionSel.value || null;
        if (!title) {
            fail('A title is required', dialog.querySelector('[data-field="title"]'));
            return;
        }
        try {
            if (type === 'file') {
                const fileInput = dialog.querySelector('[data-field="file"]');
                const file = fileInput.files?.[0];
                if (!file) {
                    fail('Choose a file to upload', fileInput);
                    return;
                }
                const bytes = await readFileAsBytes(file);
                const result = await uploadStashFile({
                    title,
                    filename: file.name,
                    content: bytesToBase64(bytes),
                    content_type: file.type || 'application/octet-stream',
                    scope: 'personal',
                    collection_id: collectionId ? String(collectionId) : null,
                });
                if (result?.error) {
                    fail(result.error.message || 'Upload failed');
                    return;
                }
                const item = result?.item || result?.data || result;
                close();
                if (item?.id) {
                    updateHash('plexistash', item.id);
                    await openSuiteHome('plexistash', item, false);
                }
                window.showToast('Stash item uploaded', 'success');
                return;
            }
            const metadata = {};
            if (type === 'link') {
                const url = dialog.querySelector('[data-field="url"]').value.trim();
                if (!/^https?:\/\//i.test(url)) {
                    fail('A valid http(s) URL is required for links', dialog.querySelector('[data-field="url"]'));
                    return;
                }
                metadata.url = url;
            } else if (type === 'shortcut') {
                const target = dialog.querySelector('[data-field="target"]').value.trim();
                if (!target) {
                    fail('A target item id is required for shortcuts', dialog.querySelector('[data-field="target"]'));
                    return;
                }
                metadata.target_item_id = target;
            }
            const result = await createStashItem({
                item_type: type,
                title,
                scope: 'personal',
                collection_id: collectionId ? String(collectionId) : null,
                metadata,
            });
            if (result?.error) {
                fail(result.error.message || 'Could not create item');
                return;
            }
            const item = result?.item || result?.data || result;
            close();
            if (item?.id) {
                updateHash('plexistash', item.id);
                await openSuiteHome('plexistash', item, false);
            }
            window.showToast('Stash item created', 'success');
        } catch (error) {
            fail(error.message || 'Could not create item');
        }
    });

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    // The launcher controls that open this dialog ("+ New", "New note" /
    // "New link", "Upload") sit far from the body-appended overlay. Land
    // focus on the Title field so keyboard users can fill in or dismiss the
    // dialog without a long Tab tour back through the launcher.
    dialog.querySelector('[data-field="title"]')?.focus?.();
}

