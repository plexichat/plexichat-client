/**
 * Modal surfaces respect device safe areas.
 *
 * The shell already reserves --safe-area-top / --safe-area-bottom for notched
 * phones (see responsive.css), but the modal layers did not: `.modal` had no
 * padding at all, `.modal-content.modal-fullscreen` painted edge-to-edge so
 * its header/close control sat under the notch and its footer under the home
 * indicator, and `.pcx-dialog` only had a fixed --space-md pad. Landscape
 * cutouts also expose the missing left/right tokens. Scalar CSS-text
 * assertions only - no happy-dom DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/components/modals.css'));
const variables = read('../../src/css/base/variables.css');
const modalJs = read('../../src/js/ui/modal.js');
const dialogStackJs = read('../../src/js/ui/dialog-stack.js');
const serverSettingsJs = read('../../src/js/modules/servers/parts/server-settings-ui.js');

/** Declaration block of the rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
  const start = css.indexOf(needle);
  assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
  return css.slice(open + 1, close);
}

const SIDES = ['top', 'right', 'bottom', 'left'];

test('every safe-area side has a token with a zero fallback', () => {
  for (const side of SIDES) {
    assert.match(
      variables,
      new RegExp(`--safe-area-${side}:\\s*env\\(safe-area-inset-${side},\\s*0px\\)\\s*;`),
      `--safe-area-${side} must be declared (portrait only had top/bottom)`,
    );
  }
});

test('the classic modal layer pads every safe-area side', () => {
  const block = blockStartingWith('.modal {');
  for (const side of SIDES) {
    assert.match(block, new RegExp(`var\\(--safe-area-${side}\\)`),
      `.modal must clear the ${side} inset`);
  }
  assert.match(
    block,
    /padding:\s*var\(--safe-area-top\)\s+var\(--safe-area-right\)\s+var\(--safe-area-bottom\)\s+var\(--safe-area-left\)\s*;/,
    'the insets must be applied as padding, not offsets that move the overlay',
  );
});

test('the fullscreen modal keeps its edge-to-edge frame but pads its contents', () => {
  const block = blockStartingWith('.modal-content.modal-fullscreen {');
  assert.match(block, /width:\s*100vw\s*;/, 'the frame still paints edge-to-edge');
  assert.match(block, /height:\s*100dvh\s*;/, 'the frame still fills the dynamic viewport');
  for (const side of SIDES) {
    assert.match(
      block,
      new RegExp(`calc\\(var\\(--space-lg\\)\\s*\\+\\s*var\\(--safe-area-${side}\\)\\)`),
      `the ${side} inset must be added to the existing frame padding`,
    );
  }
});

test('the shared dialog service keeps its panel off cutouts', () => {
  const block = blockStartingWith('.pcx-dialog {');
  for (const side of SIDES) {
    assert.match(
      block,
      new RegExp(`max\\(var\\(--space-md\\),\\s*var\\(--safe-area-${side}\\)\\)`),
      `the ${side} inset must win when it is larger than the spacing token`,
    );
  }
});

test('the surfaces under assertion are really emitted by the app', () => {
  assert.match(modalJs, /modal\.className = 'modal'/, 'modal.js mounts the classic modal layer');
  assert.match(serverSettingsJs, /modal-content modal-large modal-fullscreen/,
    'server settings opens the fullscreen modal');
  assert.match(dialogStackJs, /pcx-dialog/, 'dialog-stack.js builds the shared dialog surface');
});
