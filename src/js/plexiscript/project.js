/**
 * Pure multi-file project management for PlexiScript.
 *
 * The editor becomes a lightweight project: a set of named files, one active
 * at a time, persisted inside the artifact payload alongside the legacy
 * single-file `source`/`content` shape. Dependency-free so the file-tree and
 * tab logic can be unit-tested in isolation.
 */

const MAX_FILES = 200;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_NAME_LENGTH = 120;

/**
 * Normalize a project payload into a list of files.
 * @param {*} payload - the artifact payload.
 * @returns {Array<{id:string,name:string,content:string}>}
 */
export function projectFromPayload(payload) {
    const files = [];
    if (payload && Array.isArray(payload.files)) {
        for (const file of payload.files.slice(0, MAX_FILES)) {
            if (!file || typeof file.name !== 'string') continue;
            files.push({
                id: typeof file.id === 'string' ? file.id : makeId(),
                name: file.name.slice(0, MAX_NAME_LENGTH),
                content: typeof file.content === 'string' ? file.content : '',
            });
        }
    }
    if (files.length === 0) {
        // Legacy single-file artifact: seed the project with the old content.
        let content = '';
        if (payload && typeof payload.content === 'string') {
            content = payload.content;
        } else if (payload && payload.source != null) {
            try {
                const data = typeof payload.source === 'string' ? JSON.parse(payload.source) : payload.source;
                if (data && typeof data.content === 'string') content = data.content;
            } catch {
                content = '';
            }
        }
        const name = payload && typeof payload.filename === 'string' ? payload.filename : 'untitled.txt';
        files.push({ id: makeId(), name: name || 'untitled.txt', content });
    }
    return files;
}

/**
 * Serialize a project to the payload shape ({ files } plus the active file's
 * content mirrored for the legacy consumers).
 * @param {Array} files
 * @param {string} activeId
 * @param {string} language
 * @returns {Object} payload fragment ({ files, content, filename, language }).
 */
export function projectToPayload(files, activeId, language) {
    const active = (files || []).find((f) => f.id === activeId) || (files || [])[0];
    return {
        files: (files || []).map((f) => ({
            id: f.id,
            name: f.name,
            content: f.content,
        })),
        content: active ? active.content : '',
        filename: active ? active.name : 'untitled.txt',
        language: language || 'plaintext',
    };
}

/**
 * Validate a file name and enforce the size bound.
 * @returns {{error?: string, name?: string}}
 */
export function validateFileName(name) {
    const trimmed = String(name == null ? '' : name).trim();
    if (!trimmed) return { error: 'File name is required.' };
    if (trimmed.length > MAX_NAME_LENGTH) return { error: 'File name too long.' };
    if (/[\\/]/.test(trimmed)) return { error: 'File names cannot contain slashes.' };
    return { name: trimmed };
}

/**
 * Add or update a file, enforcing the size bound.
 * @param {Array} files
 * @param {Object} file - { id?, name, content }
 * @returns {{error?: string, files?: Array, id?: string}}
 */
export function upsertFile(files, file) {
    const nameCheck = validateFileName(file && file.name);
    if (nameCheck.error) return { error: nameCheck.error };
    const content = String(file && file.content != null ? file.content : '');
    if (content.length > MAX_FILE_BYTES) {
        return { error: `File exceeds ${Math.round(MAX_FILE_BYTES / 1024)}KB limit.` };
    }
    const list = (files || []).slice();
    if (file.id) {
        const idx = list.findIndex((f) => f.id === file.id);
        if (idx !== -1) {
            list[idx] = { ...list[idx], name: nameCheck.name, content };
            return { files: list, id: file.id };
        }
    }
    if (list.length >= MAX_FILES) return { error: `Project is limited to ${MAX_FILES} files.` };
    const id = makeId();
    list.push({ id, name: nameCheck.name, content });
    return { files: list, id };
}

/**
 * Remove a file, returning the new list and a fallback active id.
 * @returns {{files: Array, activeId: string|null}}
 */
export function removeFile(files, id) {
    const list = (files || []).filter((f) => f.id !== id);
    return { files: list, activeId: list.length ? list[0].id : null };
}

let counter = 0;
function makeId() {
    counter += 1;
    return 'f' + Date.now().toString(36) + '-' + counter + '-' + Math.random().toString(36).slice(2, 6);
}

export { MAX_FILES, MAX_FILE_BYTES };
