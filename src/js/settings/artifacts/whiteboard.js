import { clearFieldError, flagFieldError } from '../../app/form-field-errors.js';
import { validateWhiteboardAutoSave } from './validate-whiteboard-auto-save.js';

function syncSetting(key, value) {
  const payload = {};
  payload[key] = value;
  if (window.PlexiAPI && window.PlexiAPI.updateSettings) {
    window.PlexiAPI.updateSettings(payload).catch(e => console.warn('Settings sync failed:', e));
  }
}

function applyWhiteboardSetting(key, value) {
  const map = {
    whiteboard_default_color: 'whiteboard-default-color',
    whiteboard_default_width: 'whiteboard-default-width',
    whiteboard_grid_enabled: 'whiteboard-grid-enabled',
    whiteboard_auto_save: 'whiteboard-auto-save',
  };
  const id = map[key];
  if (!id) return;
  const el = document.getElementById(id);
  if (!el) return;
  if (el.type === 'checkbox') {
    el.checked = value === true || value === 'true';
  } else {
    el.value = value;
  }
}

export async function initWhiteboardSettings() {
  // Keep the inline error local to this init cycle so a stale message cannot
  // survive an account switch (cloud settings are reloaded per account). The
  // shared helper also drops any aria-invalid/description and correction
  // listener left behind by a previous cycle.
  clearFieldError('whiteboard-auto-save', 'whiteboard-auto-save-error');

  try {
    if (window.PlexiAPI && window.PlexiAPI.getSettings) {
      const result = await window.PlexiAPI.getSettings();
      const settings = result?.settings || {};
      Object.entries({
        whiteboard_default_color: settings.whiteboard_default_color,
        whiteboard_default_width: settings.whiteboard_default_width,
        whiteboard_grid_enabled: settings.whiteboard_grid_enabled,
        whiteboard_auto_save: settings.whiteboard_auto_save,
      }).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          applyWhiteboardSetting(key, value);
        }
      });
    }
  } catch (e) {
    console.warn('Failed to load whiteboard settings:', e);
  }

  const defaultColor = document.getElementById('whiteboard-default-color');
  defaultColor?.addEventListener('change', () => syncSetting('whiteboard_default_color', defaultColor.value));
  const defaultWidth = document.getElementById('whiteboard-default-width');
  defaultWidth?.addEventListener('change', () => syncSetting('whiteboard_default_width', defaultWidth.value));
  const gridEnabled = document.getElementById('whiteboard-grid-enabled');
  gridEnabled?.addEventListener('change', () => syncSetting('whiteboard_grid_enabled', gridEnabled.checked));
  const autoSave = document.getElementById('whiteboard-auto-save');
  autoSave?.addEventListener('change', () => {
    const validation = validateWhiteboardAutoSave(autoSave.value);
    if (!validation.ok) {
      // Announce through the same assertive-alert path as the settings edit
      // modal (b87af379): role=alert, aria-live=assertive, aria-invalid,
      // aria-describedby and focus, cleared on the first correction.
      flagFieldError('whiteboard-auto-save', 'whiteboard-auto-save-error', validation.error);
      return;
    }
    clearFieldError('whiteboard-auto-save', 'whiteboard-auto-save-error');
    syncSetting('whiteboard_auto_save', validation.value);
  });
}
