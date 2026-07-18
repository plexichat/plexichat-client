/**
 * Plexichat UI Utilities.
 *
 * The original monolithic implementation was split into focused modules
 * under ./ui/.  This file now simply re-exports the aggregated public API
 * so existing consumers that import from '../ui.js' keep working, and the
 * window-global registration side effects still run on import.
 */

export * from './ui/index.js';
