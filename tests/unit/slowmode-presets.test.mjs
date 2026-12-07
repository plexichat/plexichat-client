// Slowmode in channel settings is a preset <select> with a custom fallback.
// The form must keep showing a stored value that is not a preset (editing a
// channel must never round it) and must keep submitting the selected value.
// Scalar/boolean checks only - no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {
  SLOWMODE_PRESETS,
  SLOWMODE_CUSTOM,
  SLOWMODE_MIN,
  SLOWMODE_MAX,
  isSlowmodePreset,
  slowmodeFieldValues,
  slowmodeRawValue,
} = await import('../../src/js/app/slowmode-validate.js');

test('preset list matches the documented choices and stays in range', () => {
  assert.equal(
    SLOWMODE_PRESETS.map((preset) => preset.seconds).join(','),
    '0,5,10,30,60,300,900,3600',
  );
  assert.equal(SLOWMODE_PRESETS[0].seconds, SLOWMODE_MIN);
  for (const preset of SLOWMODE_PRESETS) {
    assert.equal(typeof preset.label, 'string');
    assert.equal(preset.label.length > 0, true);
    assert.equal(
      preset.seconds >= SLOWMODE_MIN && preset.seconds <= SLOWMODE_MAX,
      true,
    );
  }
  const seconds = SLOWMODE_PRESETS.map((preset) => preset.seconds);
  assert.equal(new Set(seconds).size, seconds.length);
  assert.equal(
    seconds.join(','),
    [...seconds].sort((a, b) => a - b).join(','),
  );
});

test('a preset value selects its option and hides the custom input', () => {
  assert.equal(isSlowmodePreset(0), true);
  assert.equal(isSlowmodePreset('3600'), true);
  assert.equal(isSlowmodePreset(42), false);
  assert.equal(isSlowmodePreset(SLOWMODE_MAX), false);

  const off = slowmodeFieldValues(0);
  assert.equal(off.preset, '0');
  assert.equal(off.custom, '');

  const hour = slowmodeFieldValues('3600');
  assert.equal(hour.preset, '3600');
  assert.equal(hour.custom, '');
});

test('a non-preset stored value is preserved in the custom input', () => {
  const custom = slowmodeFieldValues(42);
  assert.equal(custom.preset, SLOWMODE_CUSTOM);
  assert.equal(custom.custom, '42');

  const max = slowmodeFieldValues(SLOWMODE_MAX);
  assert.equal(max.preset, SLOWMODE_CUSTOM);
  assert.equal(max.custom, String(SLOWMODE_MAX));
});

test('missing or invalid stored values fall back to Off', () => {
  for (const raw of [undefined, null, '', NaN, -1]) {
    const field = slowmodeFieldValues(raw);
    assert.equal(field.preset, '0');
    assert.equal(field.custom, '');
  }
});

test('the submitted raw value follows the selected mode', () => {
  assert.equal(slowmodeRawValue('5', '999'), '5');
  assert.equal(slowmodeRawValue(SLOWMODE_CUSTOM, '42'), '42');
  assert.equal(slowmodeRawValue(SLOWMODE_CUSTOM, ''), '');
});

test('the channel form markup keeps the preset select and custom input', () => {
  const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
  assert.equal(/<select[^>]*id="channel-slowmode"/.test(html), true);
  assert.equal(/<input[^>]*id="channel-slowmode-custom"/.test(html), true);
  // Exactly one control per id: a duplicate would make the submit path read
  // one control while the user edits the other.
  assert.equal((html.match(/id="channel-slowmode"/g) || []).length, 1);
  assert.equal((html.match(/id="channel-slowmode-custom"/g) || []).length, 1);
});
