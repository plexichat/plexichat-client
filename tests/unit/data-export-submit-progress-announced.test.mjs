// Regression: the DSAR export form's submit button shows an aria-hidden
// spinner plus "Submitting…" inside a disabled button. That in-progress state
// was purely visual: the polite live region was cleared on submit and nothing
// announced that work had started. The pending copy is now mirrored into the
// persistent role=status / aria-live region. Scalar/attribute assertions only,
// plain DOM stubs, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const EXPORT_SRC = readFileSync(
  new URL('../../src/js/settings/account/data-export.js', import.meta.url),
  'utf8',
);

function makeStubFactory() {
  const byId = Object.create(null);
  function stubNode(tag) {
    const attrs = Object.create(null);
    return {
      tagName: String(tag).toUpperCase(),
      _id: '',
      get id() { return this._id; },
      set id(value) { this._id = String(value); byId[this._id] = this; },
      textContent: '',
      className: '',
      children: [],
      parentNode: null,
      setAttribute(name, value) { attrs[name] = String(value); },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
      },
      insertBefore(child) { this.children.unshift(child); child.parentNode = this; return child; },
    };
  }
  const doc = {
    getElementById(id) { return byId[id] || null; },
    createElement(tag) { return stubNode(tag); },
  };
  return { doc, stubNode };
}

test('the pending export state is announced in a polite status region', async () => {
  const { doc, stubNode } = makeStubFactory();
  const errorEl = stubNode('div');
  errorEl.id = 'data-export-error';
  const parent = stubNode('div');
  errorEl.parentNode = parent;

  const { announceDataExportStatus, clearDataExportStatus } = await import(
    '../../src/js/settings/account/data-export-live-status.js'
  );

  clearDataExportStatus(doc);
  assert.equal(announceDataExportStatus('Submitting export request…', doc), true);

  const region = doc.getElementById('data-export-live-region');
  assert.ok(region, 'a live region is created');
  assert.equal(region.getAttribute('role'), 'status');
  assert.equal(region.getAttribute('aria-live'), 'polite');
  assert.equal(region.textContent, 'Submitting export request…');
  assert.equal(doc.getElementById('data-export-live-region'), region, 'one persistent region');
});

test('the submit handler announces progress alongside the visual spinner', () => {
  const pendingCall = "announceDataExportStatus('Submitting export request…');";
  assert.ok(EXPORT_SRC.includes(pendingCall), 'submit path mirrors the pending copy');
  const spinner = "submitBtn.innerHTML = window.renderSpinner('sm') + ' Submitting…';";
  assert.ok(EXPORT_SRC.includes(spinner), 'visual spinner is still shown');
  assert.ok(EXPORT_SRC.indexOf(pendingCall) > EXPORT_SRC.indexOf(spinner),
    'announcement accompanies the spinner in the submit handler');
});
