# Flaky-test quarantine

This file records the timing-sensitive tests in the client suite, what was
done to make them deterministic, and the ones that still legitimately depend
on wall-clock time. The rule for this suite is: **a test waits on a signal,
not on a number of milliseconds**. A fixed sleep is acceptable only when no
deterministic signal exists and the wait is bounded and short.

## Fixed — replaced with deterministic waits

| Test | Problem | Fix |
| --- | --- | --- |
| `unit/websocket-dedup.dom.test.mjs` (`frames without a sequence…`) | `TYPING_START` became a coalesced event drained on a microtask; the test asserted synchronously and saw 0 dispatches | Calls `WebSocketManager.flushEventQueue()` explicitly before observing the fan-out |
| `unit/plexisum-conditional-format-preview.test.mjs`, `unit/plexisum-panels-cf-rules.test.mjs` | The conditional-format preview debounces `input` by 100 ms | Dispatch `change` (the source's immediate-commit path) before asserting; no sleeping |
| `unit/plexisum-print-pagination.test.mjs`, `unit/plexisum-panels-print-pages.test.mjs` | The print recompute debounces `input` by 120 ms | Dispatch `change` before asserting |
| `unit/ui-toast-manager.test.mjs` | Auto-dismiss tests waited 30–60 ms of real time | Node fake timers (`mock.timers.enable`/`tick`); the source uses bare `setTimeout`, which the mocks intercept |
| `unit/plexisum-share-link-copy-feedback.test.mjs`, `unit/plexistash-share-copy-feedback.test.mjs`, `unit/invite-link-copy-feedback.test.mjs`, `unit/plexisum-share-copy-live-announce.test.mjs`, `unit/plexistash-share-copy-live-announce.test.mjs` | Slept 1300 ms for a 1200 ms label-reset timer (only 100 ms of margin), so a loaded runner could assert before the reset fired | Node fake timers around the clipboard promise flush (`setImmediate`) and `tick(1200)`; the sources use bare `setTimeout` |
| `e2e/suite-core-flows.spec.cjs` (new) | Find highlights on an 80 ms debounce; cell writes flush through a 450 ms batch timer | Playwright auto-waiting expectations, `waitForRequest` and `waitForURL`; no fixed sleeps |
| `unit/voice-connect-watchdog.test.mjs` | Three `sleep(80)` waits for a 25 ms join watchdog armed with the bare `setTimeout` inside `window.eval(source)` (happy-dom); Node's `mock.timers` cannot intercept that global, and a loaded runner could assert before the 25 ms timer fired | Replaces `window.setTimeout`/`window.clearTimeout` after eval with an in-test fake clock (bare identifiers in the eval'd script resolve against the happy-dom window) and `tick()`s synchronously to the exact deadline boundary; no real-time waits and no production timer-factory injection needed |

## Remaining — real time is intentional

These keep a bounded real-time wait. Each entry explains why a deterministic
wait is unavailable, so a future refactor does not "fix" them by deleting the
assertion.

- **`unit/plexiscribe-find-confirm.test.mjs`, `unit/plexisum-sort-filter-builder.test.mjs`,
  `unit/plexisum-view-controls.test.mjs`, and similar DOM suites** — the many
  `setTimeout(resolve, 0)` / `Promise.resolve()` calls flush microtasks after a
  synthetic DOM event, not wall-clock sleeps. They are deterministic.
- **`unit/suite-launcher-perf-*.test.mjs`, `unit/perf-*`, `unit/formula-*-perf.test.mjs`** —
  these measure throughput/latency (the perf-guard agent's cohort-normalized
  tests included). Real time is the thing under test; they cannot use fake
  timers.
- **`e2e/voice-panel-composer.spec.cjs`, `e2e/voice-recording-upload.spec.cjs`,
  `e2e/ui-system.spec.cjs`** — a few `page.waitForTimeout(200–500)` calls let
  CSS hover/recorder-button state settle where the UI exposes no deterministic
  "settled" signal. Replace with an `expect` on the concrete visual state if a
  stable selector becomes available.
- **`tests/e2e/helpers.cjs` (`relationshipsDelayMs`)** — an intentional,
  opt-in delay used by one spec to force a slow-relationship race; it is the
  scenario under test, not incidental timing.
