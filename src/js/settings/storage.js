/**
 * Settings Module - Local storage helpers
 * @module settings/storage
 *
 * Settings-facing names for the shared helpers in `src/js/storage.js`, so the
 * panel modules read naturally while the implementation stays in one place.
 */
export {
    readStorage as readLocalSetting,
    writeStorage as writeLocalSetting,
    removeStorage as removeLocalSetting,
} from '../storage.js';
