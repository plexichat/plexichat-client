/**
 * Lazy server-settings modal adapter for the chat shell.
 *
 * entry-main.js imports ./servers, which used to import server-settings-ui.js
 * statically. That pulled the whole settings modal -- the tab shell, the
 * AutoMod editor and the settings-only tab loaders -- into every chat page
 * load, although Server Settings is a rarely-used view reached only through
 * the server context menu or the header button.
 *
 * The opener is published synchronously so bootstrap, deep links and every
 * call site keep working; the modal chunk is fetched on the first real open
 * and reused afterwards. Settings-data helpers that gateway/live-update code
 * relies on remain in the eagerly loaded data module and are unaffected.
 */

let pending = null;

function loadServerSettings() {
    if (!pending) {
        pending = import('./server-settings-ui.js').catch((error) => {
            pending = null; // retry after a transient chunk-load failure
            throw error;
        });
    }
    return pending;
}

/** Open the view, fetching its chunk on first use. */
async function openServerSettings(...args) {
    const module = await loadServerSettings();
    return module.openServerSettings(...args);
}

// Published at module evaluation so callers that probe for the global before
// any settings chunk has been fetched still see a function.
window.openServerSettings = openServerSettings;

export { loadServerSettings, openServerSettings };
