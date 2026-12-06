// Compatibility shim: the OT implementation now lives in ./ot/ split by
// concern (text operations, document model, structural transform, diff, client).
// Import paths of the form `plexiscribe/ot.js` keep working.
export * from './ot/index.js';
export { default } from './ot/index.js';
