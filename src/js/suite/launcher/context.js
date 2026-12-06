// Late-bound launcher API.
//
// The launcher's renderers and its routing mutually called each other, which is
// why the single file could not be split cleanly: a strict import between the
// two halves would be a cycle. Modules under launcher/ therefore call the
// orchestration that still lives in launcher.js through this registry, which
// launcher.js populates once at module load (all the entries are hoisted
// function declarations, so they exist before anything calls them).
//
// Properties are read at call time, never captured, so a module may be
// evaluated before launcher.js has filled the registry in.

/** @type {Record<string, (...args: any[]) => any>} */
export const ctx = {};
