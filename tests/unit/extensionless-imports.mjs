/**
 * Module-customization hook for `node --test`: Vite resolves imports that Node
 * ESM does not. Three cases show up in src/js, and each has a counterpart the
 * bundler applies that a bare Node import needs to be told about:
 *
 *  1. Extensionless relative imports (e.g. websocket.js importing
 *     './websocket-dispatch'): retry the specifier with a `.js` extension.
 *  2. Directory imports (e.g. entry-settings.js importing './settings/
 *     applications', which is a directory holding index.js): Node rejects a
 *     relative specifier that names a directory, so retry it as
 *     `<specifier>/index.js`.
 *  3. Side-effect stylesheet imports (e.g. `import './x.css'`): Vite injects
 *     the CSS, Node refuses the extension. Stub it to an empty module so a
 *     test can import a module that pulls styles in.
 *
 * The `.js` candidate is tried before `/index.js`, matching the bundler: when
 * a name exists as both a file and a directory (src/js/state.js alongside
 * src/js/state/), `./state` means the file, and only a directory with no
 * sibling `.js` falls through to its index.
 */
export async function resolve(specifier, context, nextResolve) {
    const candidates = [];
    try {
        return await nextResolve(specifier, context);
    } catch (err) {
        if (!specifier.startsWith('.') || /\.[cm]?js(\?|$)/.test(specifier)) {
            throw err;
        }
        if (err && err.code === 'ERR_MODULE_NOT_FOUND') {
            candidates.push(specifier + '.js');
        } else if (err && err.code === 'ERR_UNSUPPORTED_DIR_IMPORT') {
            candidates.push(specifier.replace(/\/$/, '') + '.js');
            candidates.push(specifier.replace(/\/$/, '') + '/index.js');
        } else {
            throw err;
        }
    }
    for (const candidate of candidates) {
        try {
            return await nextResolve(candidate, context);
        } catch {
            // Try the next candidate; the last failure is reported below.
        }
    }
    throw new Error(`could not resolve ${specifier} from ${context.parentURL}`);
}

export async function load(url, context, nextLoad) {
    // A stylesheet is not JavaScript; the import exists for its side effect,
    // which only a bundler can apply. Hand back an empty module.
    if (url.split('?')[0].endsWith('.css')) {
        return { format: 'module', source: 'export default {};', shortCircuit: true };
    }
    return nextLoad(url, context);
}
