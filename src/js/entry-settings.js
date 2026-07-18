// Settings page entry point
import './api';
import './ui';
import './telemetry';
import './mobile';
import './settings/index';
import './settings/applications';

// Settings-specific initialization
document.addEventListener('DOMContentLoaded', () => {
  console.log('Settings page loaded');
});
