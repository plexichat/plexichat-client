import {
    searchSuite,
} from '../api/suite.js';
import {
    getArtifact,
} from '../api/artifacts.js';
import {
    createStashCollection,
    createStashItem,
    getStashCollections,
    uploadStashFile,
} from '../api/stash.js';
import {
    createSumWorkbook,
    downloadSumWorkbookFile,
} from '../api/sum.js';
import { } from './apps/plexisum/workspace.js';
import { } from './apps/plexistash/workspace.js';
import { } from './apps/plexistash/upload.js';
import {
} from './apps/plexistash/viewer.js';
import { mountArtifactWorkspace } from './shared/artifact-workspace.js';
import {
} from './apps/plexistash/stash-home.js';
import { mountLocalPlexisum } from './apps/plexisum/local-viewer.js';
import { } from './apps/artifact-apps.js';
import {
    getSuiteAppManifest,
} from './registry/app-manifests.js';
import {
    currentChatContext,
    parseSuiteHash,
    suiteHash,
    suiteHomeHash,
} from './shared/navigation.js';
import {
    ARTIFACT_DOMAIN_APPS,
    DOMAIN_SEARCH_APPS,
} from './launcher/catalog.js';
import { initialSuiteHash, state, searchGate } from './launcher/state.js';
import { filterArtifactDomainItems } from './launcher/filters.js';
import { elements, cancelSearchDebounce, setContainerLoading, setStatus, createIcon, isAppOpenable } from './launcher/ui.js';
import { ctx } from './launcher/context.js';
import {
    renderRecent,
} from './launcher/home-view.js';
import {
    renderDomainItems,
    renderArtifactDomainView,
    loadDomainHome,
    renderAppHome,
    renderUniversalHome,
    renderError,
    base64ToBytes,
    loadSuiteData,
} from './launcher/domain-view.js';

Object.assign(ctx, { updateHash, setWorkspaceMode, openArtifactWorkspace, createStashCollectionFlow, createDomainItem, openStashCreator, openLocalPlexisumFile, resyncWorkbookFromServer, openSuiteHome, openAppHome });

Object.assign(ctx, { loadDomainHome, renderError, openSuiteHome, openAppHome });
import { filterByText } from './shared/search.js';

// Capture the first validated Suite hash before the chat bootstrap can update
// history while its authenticated state is loading. The value is only used as
// an initial-route fallback; subsequent browser navigation always uses the URL.
// Apps whose homes are backed by the artifact listing endpoint. Each of these
// has its own document list, templates, search, and legacy modal editor
// adapter (window.openPlexiscribe / openPlexiscript / openWhiteboard).
function updateHash(appId = null, objectId = null) {
    const existingRoute = parseSuiteHash();
    const context = {
        serverId: existingRoute?.serverId || currentChatContext().serverId,
        channelId: existingRoute?.channelId || currentChatContext().channelId,
        conversationId: existingRoute?.conversationId || currentChatContext().conversationId,
    };
    const hash = appId
        ? suiteHash({
            appId,
            objectId,
            context,
            returnPath: existingRoute?.returnPath,
        })
        : suiteHomeHash({
            context,
            returnPath: existingRoute?.returnPath,
        });
    window.history.pushState(
        { suiteApp: appId, suiteObject: objectId },
        '',
        `${window.location.pathname}${window.location.search}${hash}`,
    );
}

// Domain workspaces (PlexiSum / PlexiStash) fill the viewport instead of
// sitting inside the scrollable launcher page. The shell switches to a fixed
// flex column so the workspace host gets a real height (a spreadsheet canvas
// must not collapse to a 320px strip inside an auto-height page).
function setWorkspaceMode(active) {
    const shell = document.getElementById('plexisuite-shell');
    if (shell) shell.classList.toggle('plexisuite-workspace-mode', Boolean(active));
}

// The standalone suite shell (suite.html) owns the whole browser viewport and
// has no chat DOM to restore. "Closing the suite" there means navigating to
// the Plexichat app page.
function isStandaloneSuitePage() {
    return typeof document !== 'undefined'
        && document.body?.classList.contains('suite-page') === true;
}

function showSuiteShell() {
    const { shell, chat, launcherButton } = elements();
    if (!shell) return;
    shell.classList.remove('hidden');
    shell.setAttribute('aria-hidden', 'false');
    chat?.classList.add('hidden');
    chat?.setAttribute('aria-hidden', 'true');
    launcherButton?.setAttribute('aria-expanded', 'true');
}

function handleSwitcherKeydown(event) {
    const { switcher } = elements();
    if (!switcher || switcher.classList.contains('hidden')) return;
    const items = [...switcher.querySelectorAll('.plexisuite-switcher-item:not([disabled])')];
    if (event.key === 'Escape') {
        event.preventDefault();
        closeSwitcher();
        return;
    }
    if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1 + items.length) % items.length;
    if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    items[next]?.focus();
}

function closeSwitcher(restoreFocus = true) {
    const { switcher, switcherButton } = elements();
    const wasOpen = switcher && !switcher.classList.contains('hidden');
    switcher?.classList.add('hidden');
    switcherButton?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && wasOpen && state.switcherPreviousFocus instanceof HTMLElement) {
        state.switcherPreviousFocus.focus();
    }
    state.switcherPreviousFocus = null;
}

function restoreChatContext(route) {
    if (!route) return;
    const serverId = route.serverId;
    const channelId = route.channelId || route.conversationId;

    // Start the callback in a promise microtask: Promise.resolve(fn()) still
    // evaluates fn() synchronously and would leak a throwing chat adapter.
    void Promise.resolve().then(async () => {
        // Chat-side restoration (selectServer/autoOpenLastChat) records its own
        // history entries. Those would stack on top of the suite exit entry
        // pushed by pushSuiteExitLocation(), so browser Back would reopen chat
        // home instead of the Suite app the user just left. Redirect pushes to
        // replaces for the duration of the restoration only.
        const originalPushState = window.history.pushState;
        // Named at this scope, not on the function expression: the finally
        // block below compares against it, and a function expression's own
        // name is only visible inside itself (the old form threw a
        // ReferenceError on every exit).
        const replaceOnlyPushState = function (...args) {
            return window.history.replaceState.apply(window.history, args);
        };
        window.history.pushState = replaceOnlyPushState;
        try {
            if (!channelId) {
                // The Suite route carried no chat context (e.g. a cold deep link
                // into an app before any channel was selected). Restore the last
                // chat instead of dropping the user onto a blank surface.
                if (typeof window.autoOpenLastChat === 'function') {
                    await window.autoOpenLastChat();
                } else if (typeof window.selectServer === 'function') {
                    await window.selectServer('home', false);
                }
                return;
            }
            if (serverId && typeof window.selectServer === 'function') {
                await window.selectServer(serverId, false);
            } else if (typeof window.selectServer === 'function') {
                await window.selectServer('home', false);
            }
            if (typeof window.selectChannel === 'function') {
                await window.selectChannel(channelId);
            }
        } finally {
            // Only unwrap while our patch is still installed: if another
            // subsystem swapped pushState meanwhile, leave theirs in place.
            if (window.history.pushState === replaceOnlyPushState) {
                window.history.pushState = originalPushState;
            }
        }
    }).catch((error) => {
        console.warn('Could not restore chat context:', error);
    });
}

function pushSuiteExitLocation(route) {
    if (route?.returnPath) {
        window.history.pushState({}, '', route.returnPath);
    } else {
        // The explicit header action is an exit to Plexichat, not merely
        // a visual close. Do not leave a Suite hash in the address bar.
        window.history.pushState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`,
        );
    }
}

function closeSuiteShell(updateLocation = true) {
    // Standalone suite shell: exiting to Plexichat is a real page navigation.
    if (isStandaloneSuitePage()) {
        window.location.href = '/app';
        return;
    }
    state.routeGeneration += 1;
    const { shell, chat, launcherButton } = elements();
    const route = parseSuiteHash();
    closeSwitcher();
    shell?.classList.add('hidden');
    shell?.setAttribute('aria-hidden', 'true');
    chat?.classList.remove('hidden');
    chat?.setAttribute('aria-hidden', 'false');
    launcherButton?.setAttribute('aria-expanded', 'false');
    state.activeAppId = null;
    restoreChatContext(route);
    if (updateLocation) {
        pushSuiteExitLocation(route);
    }
}

// When the dedicated editor (opened from a Suite artifact workspace) closes
// while a Suite deep link is still in the address bar, drop the stale Suite
// route so the URL matches the UI the user is actually looking at.
function resetEmbeddedArtifactHash() {
    const route = parseSuiteHash();
    if (!route?.appId) return;
    pushSuiteExitLocation(route);
}

async function openArtifactWorkspace(app, item, routeGeneration = state.routeGeneration) {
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
async function createStashCollectionFlow() {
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

async function createDomainItem(appId) {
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
async function openStashCreator({ initialType = null } = {}) {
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
            <input type="text" class="form-input" data-field="title" maxlength="500" placeholder="Item title" />
        </label>
        <label class="plexisuite-field" data-only="link">
            <span>URL</span>
            <input type="url" class="form-input" data-field="url" placeholder="https://..." />
        </label>
        <label class="plexisuite-field" data-only="shortcut">
            <span>Target item id</span>
            <input type="text" class="form-input" data-field="target" placeholder="Stash item id" />
        </label>
        <label class="plexisuite-field">
            <span>Collection</span>
            <select class="form-input" data-field="collection">
                <option value="">— No collection —</option>
            </select>
        </label>
        <div class="plexisuite-field" data-only="file">
            <span>File</span>
            <input type="file" class="form-input" data-field="file" />
        </div>
        <p class="plexisuite-dialog-error" role="alert"></p>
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
    const fail = (message) => {
        errorEl.textContent = message;
    };

    dialog.querySelector('[data-choice="cancel"]').addEventListener('click', close);
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
    });
    dialog.querySelector('[data-choice="create"]').addEventListener('click', async () => {
        errorEl.textContent = '';
        const type = typeSel.value;
        const title = dialog.querySelector('[data-field="title"]').value.trim();
        const collectionId = collectionSel.value || null;
        if (!title) {
            fail('A title is required');
            return;
        }
        try {
            if (type === 'file') {
                const fileInput = dialog.querySelector('[data-field="file"]');
                const file = fileInput.files?.[0];
                if (!file) {
                    fail('Choose a file to upload');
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
                    fail('A valid http(s) URL is required for links');
                    return;
                }
                metadata.url = url;
            } else if (type === 'shortcut') {
                const target = dialog.querySelector('[data-field="target"]').value.trim();
                if (!target) {
                    fail('A target item id is required for shortcuts');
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
}

function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function readFileAsBytes(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

/**
 * Import/open a local ``.plexisum`` file without touching the server, greeting
 * the user with the option to upload it to PlexiStash instead.
 */
async function openLocalPlexisumFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.plexisum,application/octet-stream';
    input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        let bytes;
        let handle;
        try {
            bytes = await readFileAsBytes(file);
            const { openLocalWorkbook } = await import('./apps/plexisum/local-file.js');
            handle = await openLocalWorkbook(bytes, { title: file.name.replace(/\.plexisum$/i, '') });
        } catch (error) {
            window.showToast(`Could not open .plexisum file: ${error.message || 'invalid file'}`, 'error');
            return;
        }
        const choice = await askUploadToStash(file.name);
        if (choice === 'upload') {
            await uploadLocalToStash(handle, bytes, file.name);
            handle.close();
        } else if (choice === 'open') {
            renderLocalPlexisum(handle, bytes, file.name);
        } else {
            handle.close();
        }
    });
    input.click();
}

function askUploadToStash(filename) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'plexisuite-dialog-overlay';
        const dialog = document.createElement('div');
        dialog.className = 'plexisuite-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Upload to PlexiStash?');
        dialog.innerHTML = `
            <h3>Upload to PlexiStash?</h3>
            <p>“${window.escapeHtml(filename)}” is open locally. Upload it to PlexiStash to keep it in your vault, or keep it local only.</p>
            <div class="plexisuite-dialog-actions">
                <button type="button" class="btn btn-secondary" data-choice="open">Open locally</button>
                <button type="button" class="btn btn-primary" data-choice="upload">Upload to PlexiStash</button>
            </div>
        `;
        const done = (choice) => {
            overlay.remove();
            resolve(choice);
        };
        dialog.querySelector('[data-choice="open"]').addEventListener('click', () => done('open'));
        dialog.querySelector('[data-choice="upload"]').addEventListener('click', () => done('upload'));
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) done(null);
        });
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
    });
}

async function uploadLocalToStash(handle, bytes, filename) {
    const { recentGrid } = elements();
    setContainerLoading(recentGrid, true, 'Uploading to PlexiStash...');
    try {
        const result = await uploadStashFile({
            title: handle.workbook.title || filename.replace(/\.plexisum$/i, ''),
            filename: filename || `${handle.workbook.title || 'workbook'}.plexisum`,
            content: bytesToBase64(bytes),
            content_type: 'application/x-plexisum',
            scope: 'personal',
            metadata: { kind: 'plexisum', revision: handle.workbook.current_revision },
        });
        if (result?.error) {
            window.showToast(`Could not upload to PlexiStash: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const item = result?.item || result?.data || result;
        window.showToast('Uploaded to PlexiStash', 'success');
        if (item?.id) {
            updateHash('plexistash', item.id);
            await openSuiteHome('plexistash', item, false);
        }
    } finally {
        setContainerLoading(recentGrid, false);
    }
}

function renderLocalPlexisum(handle, bytes, filename) {
    const { recentGrid, recentTitle, recentStatus } = elements();
    if (!recentGrid) return;
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    setWorkspaceMode(true);
    recentTitle.textContent = 'Local workbook';
    setStatus(recentStatus, 'Local file');
    mountLocalPlexisum(recentGrid, {
        handle,
        filename,
        onUpload: () => void uploadLocalToStash(handle, bytes, filename),
        onBack: () => void openSuiteHome('plexisum'),
        onResyncFromServer: () => resyncWorkbookFromServer(handle.workbook.id, handle.workbook.title),
    });
}

/** Replace the current local copy with the live server copy of a workbook. */
async function resyncWorkbookFromServer(workbookId, title) {
    try {
        const file = await downloadSumWorkbookFile(workbookId);
        if (file?.error || !file?.content) {
            window.showToast('Could not re-download the server copy', 'error');
            return false;
        }
        const bytes = base64ToBytes(file.content);
        const { openLocalWorkbook } = await import('./apps/plexisum/local-file.js');
        const fresh = await openLocalWorkbook(bytes, { title });
        renderLocalPlexisum(fresh, bytes, `${title || 'workbook'}.plexisum`);
        return true;
    } catch (error) {
        window.showToast(`Could not re-download the server copy: ${error.message || 'request failed'}`, 'error');
        return false;
    }
}

async function openSuiteHome(appId = null, selectedItem = null, updateLocation = true) {
    try {
        await openSuiteHomeInner(appId, selectedItem, updateLocation);
    } catch (err) {
        // Callers use `void openSuiteHome(...)` so a rejection would surface as
        // an unhandled error. Recover to the universal home instead of leaving
        // the shell stuck on a broken app destination.
        console.error('openSuiteHome failed:', err);
        state.activeAppId = null;
        const routeUi = elements();
        setContainerLoading(routeUi.recentGrid, false);
        routeUi.recentGrid?.setAttribute('aria-busy', 'false');
        if (typeof renderUniversalHome === 'function') renderUniversalHome();
        window.showToast('Could not open this app. Please try again.', 'error');
    }
}

async function openSuiteHomeInner(appId = null, selectedItem = null, updateLocation = true) {
    // Invalidate any universal search render before changing destinations.
    // Otherwise an obsolete request can leave a spinner or aria-busy state on
    // the next app home after its finally block correctly ignores stale data.
    state.searchRequestSeq += 1;
    cancelSearchDebounce();
    const routeUi = elements();
    setContainerLoading(routeUi.recentGrid, false);
    routeUi.recentGrid?.setAttribute('aria-busy', 'false');
    if (appId && !getSuiteAppManifest(appId)) {
        // Unknown app ids must never silently drop the user back into chat:
        // render the Suite home (the standalone shell keeps its chrome).
        state.activeAppId = null;
        if (!isStandaloneSuitePage()) window.closeSuiteShell(false);
        renderUniversalHome();
        window.showToast('Unknown PlexiSuite app — showing the Suite home instead.', 'warning');
        return;
    }
    const routeGeneration = ++state.routeGeneration;
    // Claim the route before any await. The data loader uses this state to
    // avoid presenting the universal home over a requested app destination.
    state.activeAppId = appId;
    showSuiteShell();
    closeSwitcher();
    // The search box is shared across apps; clear a stale query so it does
    // not silently filter the newly opened app's domain list.
    const searchInput = elements().search;
    if (searchInput && searchInput.value) {
        searchInput.value = '';
    }
    if (updateLocation) updateHash(appId, selectedItem?.id || null);

    if (!state.initialized) {
        if (!state.activeAppId) renderUniversalHome();
        if (!state.suiteDataPromise) {
            state.suiteDataPromise = loadSuiteData().finally(() => {
                state.suiteDataPromise = null;
            });
        }
        await state.suiteDataPromise;
    }
    if (routeGeneration !== state.routeGeneration) return;
    if (appId) {
        const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
        if (appId === 'plexichat') {
            window.closeSuiteShell(updateLocation);
            if (!updateLocation) {
                // Browser back/forward should land on the canonical chat URL;
                // the restored server/channel context is applied by
                // restoreChatContext(), not encoded in an unknown hash.
                window.history.replaceState(
                    {},
                    '',
                    `${window.location.pathname}${window.location.search}`,
                );
            }
            return;
        }
        if (!isAppOpenable(app)) {
            window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
            renderUniversalHome();
            window.showToast(`${app?.label || 'This app'} is currently unavailable.`, 'warning');
            return;
        }
        renderAppHome(appId, selectedItem, routeGeneration);
        if (routeGeneration !== state.routeGeneration) return;
    } else renderUniversalHome();
}

function openAppHome(appId, selectedItem = null) {
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;
    if (!isAppOpenable(app)) {
        window.showToast(`${app.label} is currently unavailable.`, 'warning');
        return;
    }
    if (appId === 'plexichat') {
        // closeSuiteShell() both records the suite exit history entry and
        // restores the chat context (restoreChatContext); an explicit
        // selectServer() here would push a duplicate /app entry on top and
        // break browser Back back into the Suite app.
        window.closeSuiteShell();
        return;
    }
    void openSuiteHome(appId, selectedItem);
}

function renderSwitcher() {
    const { switcher, switcherButton } = elements();
    if (!switcher) return;
    state.switcherPreviousFocus = document.activeElement;
    switcher.innerHTML = '';
    for (const app of state.apps) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'plexisuite-switcher-item';
        item.setAttribute('role', 'menuitem');
        item.append(createIcon(app.icon));
        const label = document.createElement('span');
        label.textContent = app.label;
        item.appendChild(label);
        if (isAppOpenable(app)) {
            item.addEventListener('click', () => openAppHome(app.id));
        } else {
            item.disabled = true;
            item.setAttribute('aria-disabled', 'true');
        }
        switcher.appendChild(item);
    }
    switcher.classList.remove('hidden');
    switcherButton?.setAttribute('aria-expanded', 'true');
    switcher.querySelector('.plexisuite-switcher-item:not([disabled])')?.focus();
}

async function handleSearch(event) {
    const query = event.target.value.trim().toLowerCase();
    const requestSeq = ++state.searchRequestSeq;
    const { recentGrid, recentStatus, recentTitle } = elements();

    if (DOMAIN_SEARCH_APPS.includes(state.activeAppId)) {
        // This branch filters already-loaded in-memory items for instant
        // feedback. Domain apps additionally fire a debounced server-side
        // title search so results are not limited to the first loaded page.
        setContainerLoading(recentGrid, false);
        recentGrid?.setAttribute('aria-busy', 'false');
        const app = getSuiteAppManifest(state.activeAppId);
        if (app) recentTitle.textContent = app.label || 'Search results';
        if (state.activeAppId === 'plexisum' || state.activeAppId === 'plexistash') {
            const appId = state.activeAppId;
            renderDomainItems(appId, filterByText(state[appId === 'plexistash' ? 'stash' : 'sum'].items, query, [
                'title',
                'description',
                'item_type',
                'scope',
                'tags',
                'current_revision',
            ]), state[appId === 'plexistash' ? 'stash' : 'sum'].hasMore);
            cancelSearchDebounce();
            await searchGate.wait(250);
            if (requestSeq !== state.searchRequestSeq || state.activeAppId !== appId) return;
            await loadDomainHome(appId, null, state.routeGeneration, query);
            return;
        }
        const source = state.artifactItems[state.activeAppId] || [];
        renderArtifactDomainView(
            state.activeAppId,
            filterArtifactDomainItems(state.activeAppId, source, query),
            query,
        );
        return;
    }

    const filteredApps = state.apps.filter((app) => app.label.toLowerCase().includes(query));
    document.querySelectorAll('.plexisuite-app-card').forEach((card) => {
        card.classList.toggle('hidden', Boolean(query) && !filteredApps.some((app) => app.id === card.dataset.appId));
    });

    if (!query) {
        cancelSearchDebounce();
        document.querySelectorAll('.plexisuite-app-card').forEach((card) => {
            card.classList.remove('hidden');
        });
        setContainerLoading(recentGrid, false);
        recentGrid?.setAttribute('aria-busy', 'false');
        renderUniversalHome();
        return;
    }

    cancelSearchDebounce();
    // Avoid consuming a request/rate-limit slot for every keystroke while
    // keeping sequence protection below for requests that are already in flight.
    await searchGate.wait(200);
    if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;

    recentTitle.textContent = 'Search results';
    setStatus(recentStatus, 'Searching PlexiSuite...');
    setContainerLoading(recentGrid, true, 'Searching PlexiSuite...');
    try {
        const result = await searchSuite(query);
        if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;
        if (result?.error) {
            renderError(recentGrid, result.error.message || 'Search is unavailable.', () => {
                void handleSearch({ target: elements().search });
            });
            setStatus(recentStatus, 'Search unavailable', 'alert');
            return;
        }
        const items = Array.isArray(result?.items) ? result.items : [];
        renderRecent(items);
        setStatus(recentStatus, `${items.length} result${items.length === 1 ? '' : 's'}`);
    } catch (error) {
        if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;
        renderError(recentGrid, error.message || 'Search is unavailable.', () => {
            void handleSearch({ target: elements().search });
        });
        setStatus(recentStatus, 'Search unavailable', 'alert');
    } finally {
        if (requestSeq === state.searchRequestSeq && state.activeAppId === null) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

function handleHashChange() {
    window.PLEXISUITE_INITIAL_HASH_CONSUMED = true;
    const route = parseSuiteHash();
    if (!route) {
        // The standalone suite shell has no chat to fall back to; an emptied
        // or unrecognized hash lands on the Suite home instead.
        if (isStandaloneSuitePage()) {
            void openSuiteHome();
            return;
        }
        window.closeSuiteShell(false);
        return;
    }
    void openSuiteHome(
        route.appId,
        route.objectId ? { id: route.objectId } : null,
        false,
    );
}

/**
 * Resolve a create-action string to an executable creator, using an
 * extensible registry so suite apps can wire their own create handlers
 * without editing the launcher's dispatch ladder.
 *
 * Returns a function to invoke for a known action, the string 'loading'
 * when the editor adapter hasn't finished loading yet, or null when no
 * handler is registered (caller surfaces a "not wired yet" toast).
 */
function resolveSuiteCreator(createAction) {
    if (!createAction) return null;
    const editorCreators = {
        'create-plexiscribe': window.createPlexiscribe,
        'create-plexiscript': window.createPlexiscript,
        'create-plexiboard': window.createWhiteboard,
    };
    if (createAction in editorCreators) {
        const creator = editorCreators[createAction];
        return typeof creator === 'function' ? creator : 'loading';
    }
    if (createAction === 'create-plexistash-item') return () => void createDomainItem('plexistash');
    if (createAction === 'create-plexisum-workbook') return () => void createDomainItem('plexisum');
    if (
        window.SuiteAppCreators
        && typeof window.SuiteAppCreators[createAction] === 'function'
    ) {
        return window.SuiteAppCreators[createAction];
    }
    return null;
}

function init() {
    if (state.initialized || typeof document === 'undefined') return;
    const ui = elements();
    if (!ui.shell || !ui.launcherButton) return;
    state.initialized = false;

    ui.launcherButton.addEventListener('click', () => {
        // On the chat page the mark opens the standalone suite shell. On the
        // standalone page the shell chrome owns this button as the app-picker
        // trigger; navigating home here would both fight the picker and push
        // an extra #suite=home entry onto browser history.
        if (isStandaloneSuitePage()) return;
        window.location.href = '/suite';
    });
    // Note: the duplicate "Open Plexichat" header button (#plexisuite-back-chat)
    // was removed from app.html — chat opens via its app card / rail item.
    ui.switcherButton?.addEventListener('click', () => {
        if (ui.switcher?.classList.contains('hidden')) renderSwitcher();
        else closeSwitcher();
    });
    ui.switcher?.addEventListener('keydown', handleSwitcherKeydown);
    ui.search?.addEventListener('input', handleSearch);
    ui.createButton?.addEventListener('click', () => {
        if (state.activeAppId) {
            const app = getSuiteAppManifest(state.activeAppId);
            const createAction = app?.createAction;
            const creator = resolveSuiteCreator(createAction);
            if (typeof creator === 'function') {
                creator();
            } else if (creator === 'loading') {
                window.showToast(`${app?.label || 'This app'} editor is still loading. Please try again.`, 'warning');
            } else {
                window.showToast(`${app?.label || 'This app'} creation is not wired yet.`, 'info');
            }
        } else {
            window.showToast('Choose an app to create something new.', 'info');
        }
    });
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);

    // All entry-main modules finish evaluating before DOMContentLoaded, so
    // window.ArtifactPanel is guaranteed to be available by init time.
    if (
        typeof window.ArtifactPanel !== 'undefined'
        && typeof window.ArtifactPanel.on === 'function'
    ) {
        window.ArtifactPanel.on('close', resetEmbeddedArtifactHash);
    }

    let route = parseSuiteHash();
    if (!route && !window.location.hash) {
        route = parseSuiteHash(initialSuiteHash);
    }
    window.PLEXISUITE_INITIAL_HASH_CONSUMED = true;
    window.PLEXISUITE_INITIAL_HASH = '';
    if (route) {
        void openSuiteHome(
            route.appId,
            route.objectId ? { id: route.objectId } : null,
            false,
        );
    } else if (window.location.hash) {
        window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`,
        );
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}

window.openSuiteHome = openSuiteHome;
window.closeSuiteShell = closeSuiteShell;
window.initSuiteLauncher = init;

export { init as initSuiteLauncher, openSuiteHome, closeSuiteShell };
