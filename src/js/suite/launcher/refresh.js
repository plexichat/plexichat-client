// Minimal shared hook for re-opening a Suite home after work that lives
// outside the launcher -- e.g. a Stash upload that just added items and needs
// the home refreshed so the new files show up.
//
// This is deliberately tiny and import-free. Importers that only need to
// trigger a refresh (notably the Stash uploader) can import this shim instead
// of launcher.js, so the launcher's full render/router graph is not pulled into
// a second chunk by a dynamic import. launcher.js installs
// `window.openSuiteHome` when it loads, which is what this shim calls through.
//
/** @param {string} appId @param {*} [selectedItem] @param {boolean} [updateLocation] */
export function openSuiteHome(appId, selectedItem = null, updateLocation = false) {
    const open = globalThis.openSuiteHome;
    if (typeof open === "function") return open(appId, selectedItem, updateLocation);
    return undefined;
}
