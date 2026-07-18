/**
 * Settings Module - Privacy Index
 * @module settings/privacy
 */

import { setupPrivacyToggles, setupDefaultDMSettings, setupTelemetrySettings } from './toggles.js';

/**
 * Initializes the privacy section
 * @function
 * @export
 * @name initPrivacy
 */
export function initPrivacy() {
    setupPrivacyToggles();
    setupDefaultDMSettings();
    setupTelemetrySettings();
}

export { setupPrivacyToggles, setupDefaultDMSettings, setupTelemetrySettings };