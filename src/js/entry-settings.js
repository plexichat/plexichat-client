// Settings page entry point
import './api';
import './ui';
import './telemetry';
import './mobile';
import './settings/index';
import './settings/applications';
import { registerTooltip } from './ui/tooltip.js';

// Settings-specific initialization
document.addEventListener('DOMContentLoaded', () => {
  console.log('Settings page loaded');
  // The help badge's bubble used to be a CSS ::after with position:absolute,
  // painted inside .settings-main (overflow-y:auto / contain:layout paint).
  // Near the scroller's top edge its text was clipped. Portal it through the
  // shared tooltip system instead: a position:fixed bubble appended to <body>
  // and clamped into the viewport. Mark the trigger so CSS drops the old
  // pseudo bubble and the two never render together.
  document.querySelectorAll('.setting-tooltip[title]').forEach((el) => {
    el.setAttribute('data-tooltip-portal', '');
    registerTooltip(el, el.getAttribute('title'), { placement: 'top' });
  });
});
