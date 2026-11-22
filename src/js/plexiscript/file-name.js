/**
 * Pure validation for the inline file-name editor (rename + new file).
 *
 * DOM-free so the rename rules can be unit tested without a browser. The
 * editor uses this before touching project state, which keeps invalid names
 * (empty, traversal, too long, duplicate) out of the file list entirely.
 */

import { isPathTraversal, sanitizePath } from './security.js';

/** Mirrors project.js's MAX_NAME_LENGTH so the UI rejects names the model would truncate. */
export var MAX_NAME_LENGTH = 120;

/**
 * Validate a name typed into an inline file tab editor.
 *
 * @param {string} raw - user input (may be null/undefined).
 * @param {Array<{id:string,name:string}>} files - current project files.
 * @param {string|null} [editingId] - id being renamed (excluded from the duplicate check).
 * @returns {{valid: boolean, name?: string, error?: string}}
 */
export function validateFileNameInput(raw, files, editingId) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return { valid: false, error: 'File name cannot be empty.' };
    if (text.length > MAX_NAME_LENGTH) {
        return { valid: false, error: 'File name must be ' + MAX_NAME_LENGTH + ' characters or fewer.' };
    }
    if (isPathTraversal(text) || /[\\/]/.test(text)) {
        return { valid: false, error: 'File names cannot contain path separators or "..".' };
    }
    var name = sanitizePath(text);
    if (!name || name.length > MAX_NAME_LENGTH) {
        return { valid: false, error: 'That file name is not usable.' };
    }
    var list = Array.isArray(files) ? files : [];
    for (var i = 0; i < list.length; i++) {
        if (editingId != null && list[i].id === editingId) continue;
        if (list[i].name === name) {
            return { valid: false, error: 'A file named "' + name + '" already exists.' };
        }
    }
    return { valid: true, name: name };
}

export default { MAX_NAME_LENGTH, validateFileNameInput };
