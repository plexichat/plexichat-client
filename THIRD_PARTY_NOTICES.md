# Third-Party Notices

This file documents third-party software distributed with, or dynamically
loaded by, the Plexichat web client, together with the license audit performed
when the Univer spreadsheet renderer was integrated.

## Univer (spreadsheet engine)

The PlexiSum workbook renderer integrates the open-source Univer spreadsheet
engine: `@univerjs/core`, `@univerjs/preset-sheets-core`, and their Apache-2.0
dependency tree (`@univerjs/design`, `@univerjs/ui`, `@univerjs/sheets`,
`@univerjs/sheets-ui`, `@univerjs/sheets-formula`, `@univerjs/sheets-formula-ui`,
`@univerjs/sheets-numfmt`, `@univerjs/sheets-numfmt-ui`, `@univerjs/engine-formula`,
`@univerjs/engine-render`, `@univerjs/engine-numfmt`, `@univerjs/network`,
`@univerjs/rpc`, and their transitive dependencies).

- Project: https://github.com/dream-num/univer
- License: **Apache License 2.0** (all packages pinned to `0.25.1`; verified via
  npm registry metadata and the repository `LICENSE` file).
- Copyright: 2023-present DreamNum Co., Ltd.

### `@univerjs/protocol` and `@univerjs/telemetry` notes

`@univerjs/protocol` ships its npm tarball without a `LICENSE` file but now
carries an explicit `license: "Apache-2.0"` field (verified at 0.25.1).
`@univerjs/telemetry` (a runtime dependency of `@univerjs/sheets-ui`) has no
`license` field but **does** ship an Apache-2.0 `LICENSE` file in its tarball
(content verified). Both are packages in the `dream-num/univer` monorepo,
whose top-level `LICENSE` is Apache-2.0, so both are treated as Apache-2.0.

We do not use the standalone `@univerjs/facade` npm package at runtime; the
0.25 `FUniver` facade is imported from the `@univerjs/core/facade` subpath.

### Commercial packages are intentionally excluded

`@univerjs-pro/*` are **commercial** packages. They are hard (non-optional)
dependencies of `@univerjs/presets` and `@univerjs/preset-sheets-collaboration`,
so those packages are **not** installed. Only the Apache-2.0 OSS packages are
used. A package-level audit of the installed tree (each top-level and
`@scope/name` package, re-verified during the renderer stabilization round)
found **no copyleft** licenses (no GPL/AGPL/SSPL/MPL/EPL/LGPL) and no
commercial/unknown entries.

## Full license audit summary (as installed)

| License | Packages |
| --- | --- |
| MIT | 258 |
| Apache-2.0 | 39 |
| ISC | 19 |
| BSD-3-Clause | 15 |
| BSD-2-Clause | 6 |
| BlueOak-1.0.0 | 5 |
| MIT-0 | 3 |
| Python-2.0 | 1 |
| CC0-1.0 | 1 |
| 0BSD | 1 |

All are permissive open-source licenses. No copyleft, SSPL, or commercial
licenses are present.

## Other bundled libraries

The client also uses the following libraries under their own permissive
licenses:

- **CodeMirror 6** (`@codemirror/*`, `@lezer/*`) — MIT
- **Phosphor Icons** (`phosphor-icons`) — MIT
- **Vite** (build tooling, dev dependency) — MIT
- **Playwright** (test tooling, dev dependency) — Apache-2.0

## Modification policy

Univer is integrated **without forking**: the renderer is adapted behind our
workbook protocol (bounded-viewport REST reads + idempotent range operations)
and is never the persistence authority. Any future changes must preserve the
Apache-2.0 attribution above.
