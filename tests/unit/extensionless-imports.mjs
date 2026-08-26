/**
 * Module-customization hook for `node --test`: Vite resolves extensionless
 * relative imports (e.g. websocket.js importing './websocket-dispatch');
// Node ESM does not. This hook retries resolution with a .js extension.
 */
export async function resolve(specifier, context, nextResolve) {
    try {
        return await nextResolve(specifier, context);
    } catch (err) {
        if (
            err &&
            (err.code === 'ERR_MODULE_NOT_FOUND' || err.code === 'ERR_UNSUPPORTED_DIR_IMPORT') &&
            specifier.startsWith('.') &&
            !/\.[cm]?js(\?|$)/.test(specifier)
        ) {
            return nextResolve(specifier + '.js', context);
        }
        throw err;
    }
}
