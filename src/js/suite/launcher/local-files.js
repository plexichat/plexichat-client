import { setWorkspaceMode } from './shell.js';
// The upload-confirmation dialog interpolates a (user-controlled) picked-file
// name into an `innerHTML` template. Use the static escaper from
// `ui/sanitize.js`: the `window.escapeHtml` bridge is a plain writable global
// that any page script or DOM-clobbering gadget can replace with an identity
// function, turning the filename into a stored-XSS payload.
import { escapeHtml } from '../../ui/sanitize.js';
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
// Local file handling: turning a picked or dropped file into Stash uploads or a
// Sum workbook, and asking the server for a workspace that already exists.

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
    openSuiteHome,} from './router.js';
import {
    updateHash,} from './shell.js';

export function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

export function readFileAsBytes(file) {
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
export async function openLocalPlexisumFile() {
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
            const { openLocalWorkbook } = await import('../apps/plexisum/local-file.js');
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

export function askUploadToStash(filename) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'plexisuite-dialog-overlay';
        const dialog = document.createElement('div');
        dialog.className = 'plexisuite-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Upload to PlexiStash?');
        dialog.innerHTML = `
            <h3>Upload to PlexiStash?</h3>
            <p>“${escapeHtml(filename)}” is open locally. Upload it to PlexiStash to keep it in your vault, or keep it local only.</p>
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
        // The launcher "Open local file" control that leads here sits far
        // from this body-appended overlay in DOM order, so focus used to
        // stay on the trigger and keyboard users could neither reach the
        // choices nor dismiss the dialog without a long Tab tour. Land
        // focus on the first choice when the dialog opens.
        dialog.querySelector('[data-choice="open"]')?.focus?.();
    });
}

export async function uploadLocalToStash(handle, bytes, filename) {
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

export function renderLocalPlexisum(handle, bytes, filename) {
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
export async function resyncWorkbookFromServer(workbookId, title) {
    try {
        const file = await downloadSumWorkbookFile(workbookId);
        if (file?.error || !file?.content) {
            window.showToast('Could not re-download the server copy', 'error');
            return false;
        }
        const bytes = base64ToBytes(file.content);
        const { openLocalWorkbook } = await import('../apps/plexisum/local-file.js');
        const fresh = await openLocalWorkbook(bytes, { title });
        renderLocalPlexisum(fresh, bytes, `${title || 'workbook'}.plexisum`);
        return true;
    } catch (error) {
        window.showToast(`Could not re-download the server copy: ${error.message || 'request failed'}`, 'error');
        return false;
    }
}

