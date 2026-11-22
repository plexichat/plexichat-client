import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { ArtifactPanel } = await import('../../src/js/artifact-panel.js');

function makePanel(id) {
  return ArtifactPanel.createPanel({
    modalId: id, title: 'Doc', icon: 'ph-cube', contentHtml: '<p>hi</p>',
  });
}

test('setStatus sanitizes raw HTML instead of injecting live markup', () => {
  makePanel('status-xss');
  const bar = document.getElementById('status-xss-status-bar');
  assert.ok(bar);
  const payload =
    '<img src=x onerror="alert(1)">' +
    '<script>alert(2)</script>' +
    '<a href="javascript:alert(3)">link</a>' +
    '<span class="ok">fine</span>';
  ArtifactPanel.setStatus('status-xss', payload);
  assert.ok(!/onerror/i.test(bar.innerHTML), 'event handler stripped');
  assert.ok(!/<script/i.test(bar.innerHTML), 'script tag stripped');
  assert.ok(!/javascript:/i.test(bar.innerHTML), 'javascript: URL stripped');
  assert.ok(/class="ok"/.test(bar.innerHTML), 'benign markup preserved');
  assert.ok(/fine/.test(bar.innerHTML), 'benign text preserved');
});

test('setStatus still renders plain text via setStatusText', () => {
  makePanel('status-text');
  const bar = document.getElementById('status-text-status-bar');
  ArtifactPanel.setStatusText('status-text', '<b>literal</b>');
  assert.equal(bar.textContent, '<b>literal</b>');
});

test('the panels registry is bounded and evicts the oldest panels', () => {
  const total = 40;
  for (let i = 0; i < total; i++) makePanel('bound-' + i);
  let live = 0;
  for (let i = 0; i < total; i++) {
    if (ArtifactPanel.getPanelState('bound-' + i)) live++;
  }
  assert.ok(live <= 24, `registry must be capped at 24 entries, saw ${live}`);
  assert.equal(ArtifactPanel.getPanelState('bound-0'), null, 'oldest panel evicted');
  assert.ok(ArtifactPanel.getPanelState('bound-' + (total - 1)), 'newest panel retained');
  assert.equal(document.getElementById('bound-0'), null, 'evicted panel DOM detached');
});

test('destroyPanel unregisters and detaches explicitly', () => {
  makePanel('destroy-me');
  assert.equal(ArtifactPanel.destroyPanel('destroy-me'), true);
  assert.equal(ArtifactPanel.getPanelState('destroy-me'), null);
  assert.equal(document.getElementById('destroy-me'), null);
});
