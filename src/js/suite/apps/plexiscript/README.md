# PlexiScript

PlexiScript is the code and technical-file app. It should feel like a focused
workspace rather than a code editor appearing unexpectedly over chat.

## Home

- recent scripts and files
- project/workspace grouping
- language and file-type filters
- pinned and shared code
- templates and starter files
- new script, import, and open-from-Stash actions
- onboarding for collaboration, read-only sharing, and safe editing

## Workspace

- project/file breadcrumb
- language, branch/version, save/sync, collaborators, and share controls
- existing CodeMirror editor in a full app route
- explicit read-only and permission explanations
- safe import/export and download actions
- return-to-chat context when opened from an attachment

## Security

Code content is untrusted data. Preview and syntax highlighting must not
execute it. Any future execution feature needs a separate sandbox and must not
be implied by the editor.

## Compatibility

`window.openPlexiscript` and `window.createPlexiscript` remain embedded-mode
adapters during migration. The registry owns workspace navigation.
