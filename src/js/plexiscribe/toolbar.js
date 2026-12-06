// Compatibility shim: the ribbon now lives in ./toolbar/ split by
// responsibility (dom helpers, tab builders, popovers, action wiring).
// Import paths of the form `plexiscribe/toolbar.js` keep working.
export * from './toolbar/index.js';
