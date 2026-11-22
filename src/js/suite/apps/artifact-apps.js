/**
 * App manifests + onboarding content for the three artifact-domain PlexiSuite
 * apps: PlexiScribe (documents), PlexiScript (code), PlexiBoard (whiteboard).
 *
 * The launcher uses this data to render real app homes (onboarding, feature
 * overview, template gallery, and a create CTA) instead of a bare "no
 * documents yet" empty state. Pure data + small pure helpers so it can be
 * unit-tested without a DOM.
 */

export const ARTIFACT_APP_MANIFESTS = {
    plexiscribe: {
        id: 'plexiscribe',
        label: 'Scribe',
        artifactType: 'plexiscribe',
        description: 'Write and review documents together in real time.',
        tagline: 'Collaborative documents with live co-editing, comments, and tracked changes.',
        icon: 'ph-file-text',
        createLabel: 'New document',
        features: [
            'Rich block editor (headings, lists, quotes, code, tables, images)',
            'Real-time multi-user co-editing with operational transforms',
            'Inline comments and suggestion-mode tracked changes',
            'Revision history with restore',
            'Import/export .plexiscribe, HTML, Markdown, PDF, and plain text',
        ],
        onboardingSteps: [
            'Create a document or start from a template',
            'Invite collaborators and watch edits merge live',
            'Add comments and turn on track changes for review',
        ],
    },
    plexiscript: {
        id: 'plexiscript',
        label: 'Script',
        artifactType: 'plexiscript',
        description: 'Edit, run, and debug code in a collaborative sandbox.',
        tagline: 'A code editor with IntelliSense, a sandboxed runtime, and a terminal.',
        icon: 'ph-code',
        createLabel: 'New file',
        features: [
            'Syntax highlighting for 15+ languages with CodeMirror',
            'IntelliSense keyword/snippet completions (Ctrl+Space)',
            'Sandboxed JavaScript/TypeScript execution with a terminal',
            'Find/replace, themes, word wrap, and line numbers',
            'Real-time collaborative editing over the WebSocket fabric',
        ],
        onboardingSteps: [
            'Create a file or open an existing one',
            'Pick a language from the toolbar',
            'Run JavaScript/TypeScript in the sandbox and view output in the terminal',
        ],
    },
    plexiboard: {
        id: 'plexiboard',
        label: 'Board',
        artifactType: 'whiteboard',
        description: 'Sketch ideas on an infinite canvas with live collaborators.',
        tagline: 'An infinite canvas whiteboard with shapes, connectors, and live cursors.',
        icon: 'ph-chalkboard',
        createLabel: 'New board',
        capability: 'artifacts_whiteboard',
        features: [
            'Infinite canvas with zoom and pan',
            'Freehand pen, shapes, sticky notes, text, and templates',
            'Connectors with auto-routing and frames/sections',
            'Object select, move, resize, and inline text editing',
            'Live multi-user cursors and presence, SVG/PNG export',
        ],
        onboardingSteps: [
            'Create a board and pick a drawing tool (pen, select, connector, frame)',
            'Watch live cursors and presence while collaborators draw',
            'Share the board to collaborate in real time',
            'Viewers without artifact.edit see a read-only board with a clear banner',
        ],
    },
};

/**
 * Return the manifest for an artifact-domain app, or null.
 * @param {string} appId
 * @returns {object|null}
 */
export function artifactAppManifest(appId) {
    return ARTIFACT_APP_MANIFESTS[appId] || null;
}

/**
 * Return an ordered list of the artifact-domain app ids.
 * @returns {string[]}
 */
export function artifactAppIds() {
    return Object.keys(ARTIFACT_APP_MANIFESTS);
}
