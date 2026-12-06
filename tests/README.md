# Tests

This directory contains the tests for the Plexichat client.

## Overview

The client has three test suites:

- **Unit** (`tests/unit/`) — fast, in-process tests driven by Node's built-in
  test runner. They cover pure logic (PlexiSum, PlexiScribe, sanitizers,
  formatters) and DOM/`window` behaviour through happy-dom, and run without a
  browser.
- **End-to-end** (`tests/e2e/`) — Playwright tests that run in a real browser.
  They verify authentication, navigation, security headers, and session
  behavior.
- **Benchmarks** (`tests/bench/`) — PlexiSum function benchmarks.

## Directory structure

```
tests/
├── unit/   # Node test-runner suites (*.test.mjs) and shared helpers
├── e2e/    # Playwright end-to-end tests
└── bench/  # PlexiSum micro-benchmarks (*.bench.mjs)
```

For details about the browser suites, see `tests/e2e/README.md`. For the
timing-sensitive tests and the policy on sleeps vs. deterministic waits, see
`tests/FLAKY_TEST_QUARANTINE.md`.

## Prerequisites

Before you run the tests, make sure you have:

- Node.js and npm installed
- Project dependencies installed (`npm install`)
- For the end-to-end suite, Playwright browsers installed (`npx playwright install`)

## Run tests

### Run the unit suite

The unit suite uses Node's built-in test runner. Run it through the npm script,
which routes every `node --test` process through a memory-capped wrapper (the
glob is expanded by the shell, so it is left unquoted):

```bash
npm run test:unit
```

`scripts/run-node-test.mjs` appends `--max-old-space-size=512` to `NODE_OPTIONS`
(so each test worker dies on a ~450 MB heap instead of growing) and, on POSIX,
adds an 8 GiB `ulimit -v` backstop for native allocations. This is deliberate:
a failing assertion that deep-diffs happy-dom DOM objects once grew at ~100 MB/s
and exhausted ~30 GB of swap, freezing the host. Prefer the npm scripts (or call
the wrapper directly) over a bare `node --test`, or the cap is bypassed. Windows
has no `ulimit`, so only the V8 cap applies there; the backstop is overridable
with `PLEXICHAT_TEST_VMEM_KB`.

### Run the end-to-end suite

The default suite runs against Chromium with the Vite server at `http://localhost:5173`:

```bash
npx playwright test --project=chromium
```

You can also use the npm script, which runs the same command:

```bash
npm test
```

The default configuration starts a Vite preview server and a temporary backend. To use this default, don't set `TEST_BASE_URL` or `PLAYWRIGHT_NO_BACKEND`.

#### Run tests against all browsers

To run the full browser matrix (Chromium, Firefox, WebKit, and tablet):

```bash
PLAYWRIGHT_ALL_PROJECTS=1 npx playwright test
```

#### Run in UI mode

To debug tests interactively:

```bash
npx playwright test --ui
```

#### Run against a different server

To point tests at an already-running client instance:

```bash
TEST_BASE_URL=http://localhost:3000 npx playwright test
```

When you set `TEST_BASE_URL`, automatic backend startup is disabled.

### Run the benchmarks

```bash
npm run bench
```

## Test coverage

The `unit/` directory covers, among other things:

- PlexiSum and PlexiScribe engines and their shared parity case table
- Settings writers (theme, accent, layout) and their cloud-sync behaviour
- Sanitizers, formatters, and other pure helpers
- Cross-module contracts (global bridges, dual-store consistency)

The `e2e/` directory covers:

- Authentication rendering
- Protected-route redirects
- Response and header security checks
- Navigation and deep linking
- Session flows

## Related documentation

- [Playwright configuration](../../plexichat-client/playwright.config.js)
- [E2E test details](e2e/README.md)
