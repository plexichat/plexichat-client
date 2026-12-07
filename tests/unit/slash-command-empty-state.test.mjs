/**
 * Slash-command autocomplete: unmatched-query feedback.
 *
 * The composer's slash-command popup used to call hide() as soon as a query
 * matched no command (e.g. "/gph"). The suggestion box then vanished with no
 * explanation, so the user could not tell a typo from a disabled feature. The
 * mention popup already renders an informational "No users found" row for the
 * same situation; the slash popup should do likewise.
 *
 * These tests exercise the DOM-free view-state derivation that drives the
 * popup, using only scalar/boolean assertions (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  SLASH_COMMANDS,
  SLASH_MODES,
  filterSlashCommands,
  getSlashPopupState,
} = await import('../../src/js/app/slash-commands.js');

test('an unmatched slash query produces an informational empty popup state', () => {
  const state = getSlashPopupState('/gph-not-a-command');
  assert.equal(state.mode, 'empty',
    'an unmatched slash query must yield the "no commands found" state, not "hidden"');
  assert.equal(state.mode, SLASH_MODES.EMPTY,
    'the exported mode constant must agree with the literal "empty"');
  assert.equal(state.results.length, 0,
    'the empty state carries no selectable rows');
});

test('a partial slash query still yields selectable results', () => {
  const state = getSlashPopupState('/sp');
  assert.equal(state.mode, 'results',
    'a matching query keeps the suggestion list active');
  assert.equal(state.results.length > 0, true,
    'at least one command matches "/sp"');
  assert.equal(state.results[0].name, '/spoiler',
    'the best match is kept in order');
});

test('non-slash input keeps the popup hidden', () => {
  assert.equal(getSlashPopupState('').mode, 'hidden',
    'an empty composer must not open the popup');
  assert.equal(getSlashPopupState('hello world').mode, 'hidden',
    'ordinary text must not open the popup');
  assert.equal(getSlashPopupState('say /help').mode, 'hidden',
    'a slash mid-message is not a command query');
});

test('the empty state is reachable from the real command registry', () => {
  assert.equal(SLASH_COMMANDS.length > 0, true,
    'the command registry is populated');
  assert.equal(filterSlashCommands('/definitely-not-a-real-command').length, 0,
    'filtering a nonsense query really returns nothing');
  assert.equal(filterSlashCommands('/help').length > 0, true,
    'filtering a real command still returns a match');
});
