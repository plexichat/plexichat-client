/**
 * Declarative PlexiSuite application catalog.
 *
 * The launcher consumes this catalog as the client-side baseline. The server
 * may overlay capability and availability state at runtime.
 */

export const PLEXISUITE_APP_MANIFESTS = Object.freeze([
  Object.freeze({
    id: 'plexichat',
    label: 'Chat',
    fullLabel: 'Plexichat',
    description: 'Messages, channels, and real-time collaboration with your servers and friends.',
    icon: 'ph-chat-circle',
    color: 'chat',
    artifactTypes: [],
    capability: null,
    homePath: '/app.html#app=plexichat',
    workspacePath: '/app.html#app=plexichat&server=:serverId&channel=:channelId',
    settingsPath: null,
    onboardingPath: '/app.html#app=plexichat&onboarding=1',
    createAction: null,
    scopes: ['personal', 'conversation', 'server'],
    supportsEmbedded: false,
    supportsOffline: true,
    offlineReady: true,
  }),
  Object.freeze({
    id: 'plexiscribe',
    label: 'Scribe',
    fullLabel: 'Plexiscribe',
    description: 'Collaborative documents with live co-editing, comments, and tracked changes.',
    icon: 'ph-notebook',
    color: 'scribe',
    artifactTypes: ['plexiscribe'],
    capability: 'plexiscribe',
    homePath: '/app.html#app=plexiscribe',
    workspacePath: '/app.html#app=plexiscribe&artifact=:artifactId',
    settingsPath: '/settings.html#plexiscribe',
    onboardingPath: '/app.html#app=plexiscribe&onboarding=1',
    createAction: 'create-plexiscribe',
    scopes: ['personal', 'conversation', 'server'],
    supportsEmbedded: true,
    supportsOffline: true,
    offlineReady: false,
  }),
  Object.freeze({
    id: 'plexiscript',
    label: 'Script',
    fullLabel: 'Plexiscript',
    description: 'A code editor with IntelliSense, a sandboxed runtime, and a terminal.',
    icon: 'ph-code',
    color: 'script',
    artifactTypes: ['plexiscript'],
    capability: 'plexiscript',
    homePath: '/app.html#app=plexiscript',
    workspacePath: '/app.html#app=plexiscript&artifact=:artifactId',
    settingsPath: '/settings.html#plexiscript',
    onboardingPath: '/app.html#app=plexiscript&onboarding=1',
    createAction: 'create-plexiscript',
    scopes: ['personal', 'conversation', 'server'],
    supportsEmbedded: true,
    supportsOffline: true,
    offlineReady: false,
  }),
  Object.freeze({
    id: 'plexiboard',
    label: 'Board',
    fullLabel: 'Plexiboard',
    description: 'An infinite canvas for workshops, diagrams, and live visual collaboration.',
    icon: 'ph-chalkboard',
    color: 'board',
    artifactTypes: ['whiteboard'],
    capability: 'artifacts_whiteboard',
    homePath: '/app.html#app=plexiboard',
    workspacePath: '/app.html#app=plexiboard&artifact=:artifactId',
    settingsPath: '/settings.html#whiteboard',
    onboardingPath: '/app.html#app=plexiboard&onboarding=1',
    createAction: 'create-plexiboard',
    scopes: ['conversation', 'server'],
    supportsEmbedded: true,
    supportsOffline: false,
    offlineReady: false,
  }),
  Object.freeze({
    id: 'plexistash',
    label: 'Stash',
    fullLabel: 'Plexistash',
    description: 'A home for uploaded files, links, and notes with collections and previews.',
    icon: 'ph-vault',
    color: 'stash',
    artifactTypes: ['stash'],
    capability: 'plexistash',
    homePath: '/app.html#app=plexistash',
    workspacePath: '/app.html#app=plexistash&item=:artifactId',
    settingsPath: null,
    onboardingPath: '/app.html#app=plexistash&onboarding=1',
    createAction: 'create-plexistash-item',
    scopes: ['personal', 'server'],
    supportsEmbedded: true,
    supportsOffline: true,
    offlineReady: false,
  }),
  Object.freeze({
    id: 'plexisum',
    label: 'Sum',
    fullLabel: 'Plexisum',
    description: 'Spreadsheets with formulas, charts, pivots, and an offline-capable workbook.',
    icon: 'ph-table',
    color: 'sum',
    artifactTypes: ['sum'],
    capability: 'plexisum',
    homePath: '/app.html#app=plexisum',
    workspacePath: '/app.html#app=plexisum&workbook=:artifactId',
    settingsPath: '/settings.html#plexisum',
    onboardingPath: '/app.html#app=plexisum&onboarding=1',
    createAction: 'create-plexisum-workbook',
    scopes: ['personal', 'server'],
    supportsEmbedded: false,
    supportsOffline: true,
    // PlexiSum has a real offline workspace: workbook files are cached in
    // IndexedDB (local-cache.js) and recoverable drafts persist locally
    // (local-drafts.js), so it stays openable when the catalog request fails.
    offlineReady: true,
  }),
]);

export function getSuiteAppManifest(appId) {
  return PLEXISUITE_APP_MANIFESTS.find((app) => app.id === appId) || null;
}

export function getSuiteAppForArtifactType(artifactType) {
  return PLEXISUITE_APP_MANIFESTS.find((app) =>
    app.artifactTypes.includes(artifactType),
  ) || null;
}
