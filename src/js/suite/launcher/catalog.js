// Suite app catalog: ids, labels, hero copy, and starter templates.

import { getSuiteAppManifest } from '../registry/app-manifests.js';

export const ARTIFACT_DOMAIN_APPS = ['plexiscribe', 'plexiscript', 'plexiboard'];
export const DOMAIN_SEARCH_APPS = ['plexistash', 'plexisum', ...ARTIFACT_DOMAIN_APPS];

export function artifactTypeForApp(appId) {
    if (appId === 'plexiboard') return 'whiteboard';
    if (appId === 'plexiscript') return 'plexiscript';
    return 'plexiscribe';
}

export function artifactIconForApp(appId) {
    if (appId === 'plexiscript') return 'code';
    if (appId === 'plexiboard') return 'chalkboard';
    return 'notebook';
}

export function appLabelFor(appId) {
    return getSuiteAppManifest(appId)?.label || appId;
}

export const RECENT_TITLES = {
    plexiscribe: 'Documents',
    plexiscript: 'Files',
    plexiboard: 'Boards',
    plexistash: 'Items',
    plexisum: 'Workbooks',
};

export const APP_HERO_COPY = {
    plexiscribe: {
        kicker: 'Writing workspace',
        detail: 'Write long-form documents, notes, and plans. Create a new document or start from a template.',
    },
    plexiscript: {
        kicker: 'Code workspace',
        detail: 'Edit scripts and snippets with syntax-aware editing. Open a file or start from a template.',
    },
    plexiboard: {
        kicker: 'Visual workspace',
        detail: 'Sketch, plan, and collaborate on an infinite canvas. Create a board or start from a template.',
    },
};

export const STATUS_TONES = {
    completed: 'success',
    live: 'success',
    published: 'success',
    draft: 'warning',
    archived: 'muted',
    deleted: 'danger',
};

export function statusTone(status) {
    return STATUS_TONES[String(status || '').toLowerCase()] || 'muted';
}

// Build a canonical plexiscribe template payload matching the editor's own
// create flow (``payload.document`` = serialized JSON whose parsed value has
// ``document.content_html``). This is what makes template documents open in
// the editor with their starter HTML instead of a blank page.
export function scribeTemplatePayload(contentHtml) {
    return {
        document: JSON.stringify({
            version: 1,
            created_at: Date.now(),
            metadata: { author_id: '', author_name: '', word_count: 0 },
            document: { content_html: contentHtml },
            media: [],
        }),
    };
}

// Build a canonical plexiscript template payload matching ``serializeToPayload``
// in plexiscript.js (``payload.source`` = serialized editor metadata).
export function scriptTemplatePayload({ language, filename, content, theme = 'plexidark', tabSize = 4, fontSize = 13, wordWrap = false }) {
    return {
        source: JSON.stringify({
            version: 1,
            language,
            filename,
            content,
            theme,
            tab_size: tabSize,
            font_size: fontSize,
            word_wrap: wordWrap,
        }),
        language,
        content,
    };
}

// Starter content per app, keyed by app id. Payloads match the editor formats
// produced by the legacy create flows (plexiscribe.js / plexiscript.js /
// whiteboard.js) so a template artifact opens directly in the editor.
export const ARTIFACT_TEMPLATES = {
    plexiscribe: [
        {
            id: 'scribe-meeting-notes',
            title: 'Meeting notes',
            icon: 'notepad',
            summary: 'Agenda, decisions, and action items',
            artifactType: 'plexiscribe',
            buildPayload: () => scribeTemplatePayload('<h1>Meeting notes</h1><h2>Agenda</h2><ul><li>Item one</li><li>Item two</li></ul><h2>Decisions</h2><ul><li>Decision one</li></ul><h2>Action items</h2><ul><li>[ ] Owner — task</li></ul>'),
        },
        {
            id: 'scribe-project-brief',
            title: 'Project brief',
            icon: 'target',
            summary: 'Context, goals, scope, and milestones',
            artifactType: 'plexiscribe',
            buildPayload: () => scribeTemplatePayload('<h1>Project brief</h1><h2>Context</h2><p>Why this project exists.</p><h2>Goals</h2><ul><li>Goal one</li></ul><h2>Scope</h2><p>What is in and out of scope.</p><h2>Milestones</h2><ul><li>Milestone one</li></ul>'),
        },
        {
            id: 'scribe-daily-log',
            title: 'Daily log',
            icon: 'calendar-blank',
            summary: 'Highlights, blockers, and next steps',
            artifactType: 'plexiscribe',
            buildPayload: () => scribeTemplatePayload('<h1>Daily log</h1><h2>Highlights</h2><ul><li>What went well</li></ul><h2>Blockers</h2><ul><li>What is stuck</li></ul><h2>Next steps</h2><ul><li>What is next</li></ul>'),
        },
    ],
    plexiscript: [
        {
            id: 'script-hello-js',
            title: 'JavaScript starter',
            icon: 'code',
            summary: 'A friendly console script',
            artifactType: 'plexiscript',
            buildPayload: () => scriptTemplatePayload({
                language: 'javascript',
                filename: 'main.js',
                content: '// Welcome to Script\n// Edit this file and run it with the Run button.\n\nconst greeting = "Hello, PlexiSuite!";\nconsole.log(greeting);\n',
            }),
        },
        {
            id: 'script-python',
            title: 'Python starter',
            icon: 'terminal-window',
            summary: 'A minimal Python script',
            artifactType: 'plexiscript',
            buildPayload: () => scriptTemplatePayload({
                language: 'python',
                filename: 'main.py',
                content: '#!/usr/bin/env python3\n# Welcome to Script\n\nname = "PlexiSuite"\nprint(f"Hello, {name}!")\n',
            }),
        },
        {
            id: 'script-sql',
            title: 'SQL query',
            icon: 'database',
            summary: 'A read-only query starter',
            artifactType: 'plexiscript',
            buildPayload: () => scriptTemplatePayload({
                language: 'sql',
                filename: 'query.sql',
                content: '-- Welcome to Script\n-- Write a read-only query, then share it with your team.\n\nSELECT *\nFROM users\nORDER BY created_at DESC\nLIMIT 25;\n',
            }),
        },
    ],
    plexiboard: [
        {
            id: 'board-brainstorm',
            title: 'Brainstorm canvas',
            icon: 'chalkboard',
            summary: 'A free canvas for ideas',
            artifactType: 'whiteboard',
            buildPayload: () => ({
                board: JSON.stringify({
                    version: 2,
                    updated_at: Date.now(),
                    metadata: { author_id: '', author_name: '', participant_count: 1, tools_used: ['pen'] },
                    canvas: { width: 800, height: 600, background: '#1a1a2e', grid: { enabled: true, size: 20 } },
                    strokes: [],
                    text_elements: [],
                    shapes: [],
                    layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, z: 0 }],
                    snapshot_png: null,
                }),
            }),
        },
        {
            id: 'board-retro',
            title: 'Retro board',
            icon: 'arrow-counter-clockwise',
            summary: 'What went well, what to improve',
            artifactType: 'whiteboard',
            buildPayload: () => ({
                board: JSON.stringify({
                    version: 2,
                    updated_at: Date.now(),
                    metadata: { author_id: '', author_name: '', participant_count: 1, tools_used: ['pen'] },
                    canvas: { width: 800, height: 600, background: '#1a1a2e', grid: { enabled: true, size: 20 } },
                    strokes: [],
                    text_elements: [],
                    shapes: [],
                    layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, z: 0 }],
                    snapshot_png: null,
                }),
            }),
        },
        {
            id: 'board-roadmap',
            title: 'Roadmap planning',
            icon: 'map-trifold',
            summary: 'Milestones and delivery lanes',
            artifactType: 'whiteboard',
            buildPayload: () => ({
                board: JSON.stringify({
                    version: 2,
                    updated_at: Date.now(),
                    metadata: { author_id: '', author_name: '', participant_count: 1, tools_used: ['pen'] },
                    canvas: { width: 800, height: 600, background: '#1a1a2e', grid: { enabled: true, size: 20 } },
                    strokes: [],
                    text_elements: [],
                    shapes: [],
                    layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, z: 0 }],
                    snapshot_png: null,
                }),
            }),
        },
    ],
};


