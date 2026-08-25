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
  autoSave?.addEventListener('change', () => syncSetting('whiteboard_auto_save', autoSave.value));
}
