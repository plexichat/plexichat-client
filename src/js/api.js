/**
 * Plexichat API Client entry point.
 *
 * The implementation now lives in the `./api/` directory, split into domain
 * modules. This file is kept as a barrel so existing imports of
 * `./api.js` continue to resolve to the aggregated `PlexiAPI` facade.
 */
export { PlexiAPI } from "./api/index.js";
