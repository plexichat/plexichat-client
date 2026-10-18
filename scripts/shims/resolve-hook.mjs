/**
 * Resolve hook for the headless Univer benchmark (see register-hooks.mjs).
 * Redirects the bare `opentype.js` specifier to the package's ESM build so
 * `import { parse } from 'opentype.js'` works under Node's ESM loader.
 */
const OPENTYPE_ESM = new URL(
    '../../node_modules/opentype.js/dist/opentype.mjs',
    import.meta.url,
).href;

export async function resolve(specifier, context, nextResolve) {
    if (specifier === 'opentype.js') {
        return { url: OPENTYPE_ESM, shortCircuit: true };
    }
    return nextResolve(specifier, context);
}
