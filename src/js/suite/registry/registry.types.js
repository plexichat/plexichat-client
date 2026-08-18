/**
 * @file Contract-only types for the PlexiSuite registry.
 *
 * This file intentionally contains no runtime registration side effects. The
 * first implementation can import these typedefs and manifest data without
 * coupling app modules to window globals or the chat shell.
 */

/** @typedef {'workspace'|'embedded'} SuiteOpenMode */

/** @typedef {'personal'|'conversation'|'server'} SuiteScope */

/** @typedef {'available'|'evaluation'|'disabled_by_config'|'disabled_by_license'|'dependency_missing'|'misconfigured'} SuiteCapabilityState */

/**
 * @typedef {Object} SuiteAppManifest
 * @property {string} id Stable lowercase app identifier.
 * @property {string} label Display name.
 * @property {string} icon Phosphor icon class without the `ph-` prefix.
 * @property {string} color Stable theme token, not a raw untrusted CSS value.
 * @property {string[]} artifactTypes Artifact types opened by this app.
 * @property {string|null} capability Backend capability key.
 * @property {string} homePath Universal-home route for this app.
 * @property {string} workspacePath Route pattern for an artifact workspace.
 * @property {string|null} settingsPath App settings route (null when no settings section exists).
 * @property {string} onboardingPath App onboarding route.
 * @property {string|null} createAction Stable action name handled by the app.
 * @property {SuiteScope[]} scopes Supported ownership/sharing scopes.
 * @property {boolean} supportsEmbedded Whether chat may open an embedded editor.
 * @property {boolean} supportsOffline Whether an offline cache is planned.
 */

/**
 * @typedef {Object} SuiteCapabilityInfo
 * @property {string} feature
 * @property {SuiteCapabilityState} state
 * @property {string} message
 * @property {Record<string, unknown>} [details]
 */

/**
 * @typedef {Object} SuiteRegistryContext
 * @property {string} currentApp
 * @property {string|null} artifactId
 * @property {string|null} serverId
 * @property {string|null} channelId
 * @property {string|null} conversationId
 * @property {string|null} returnPath
 * @property {SuiteOpenMode} mode
 */

export {};
