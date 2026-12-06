function syncSetting(key, value) {
  const payload = {};
  payload[key] = value;
  if (window.PlexiAPI && window.PlexiAPI.updateSettings) {
    window.PlexiAPI.updateSettings(payload).catch(e => console.warn('Settings sync failed:', e));
  }
}

function applyPlexiscriptSetting(key, value) {
  const map = {
    plexiscript_theme: 'plexiscript-theme',
    plexiscript_font_size: 'plexiscript-font-size',
    plexiscript_tab_size: 'plexiscript-tab-size',
    plexiscript_word_wrap: 'plexiscript-word-wrap',
    plexiscript_minimap: 'plexiscript-minimap',
    plexiscript_line_numbers: 'plexiscript-line-numbers',
    plexiscript_font_ligatures: 'plexiscript-font-ligatures',
    plexiscript_auto_save: 'plexiscript-auto-save',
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

export async function initPlexiscriptSettings() {
  try {
    if (window.PlexiAPI && window.PlexiAPI.getSettings) {
      const result = await window.PlexiAPI.getSettings();
      const settings = result?.settings || {};
      Object.entries({
        plexiscript_theme: settings.plexiscript_theme,
        plexiscript_font_size: settings.plexiscript_font_size,
        plexiscript_tab_size: settings.plexiscript_tab_size,
        plexiscript_word_wrap: settings.plexiscript_word_wrap,
        plexiscript_minimap: settings.plexiscript_minimap,
        plexiscript_line_numbers: settings.plexiscript_line_numbers,
        plexiscript_font_ligatures: settings.plexiscript_font_ligatures,
        plexiscript_auto_save: settings.plexiscript_auto_save,
      }).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          applyPlexiscriptSetting(key, value);
        }
      });
    }
  } catch (e) {
    console.warn('Failed to load plexiscript settings:', e);
  }

  const theme = document.getElementById('plexiscript-theme');
  theme?.addEventListener('change', () => syncSetting('plexiscript_theme', theme.value));
  const fontSize = document.getElementById('plexiscript-font-size');
  fontSize?.addEventListener('change', () => syncSetting('plexiscript_font_size', fontSize.value));
  const tabSize = document.getElementById('plexiscript-tab-size');
  tabSize?.addEventListener('change', () => syncSetting('plexiscript_tab_size', tabSize.value));
  const wordWrap = document.getElementById('plexiscript-word-wrap');
  wordWrap?.addEventListener('change', () => syncSetting('plexiscript_word_wrap', wordWrap.checked));
  const minimap = document.getElementById('plexiscript-minimap');
  minimap?.addEventListener('change', () => syncSetting('plexiscript_minimap', minimap.checked));
  const lineNumbers = document.getElementById('plexiscript-line-numbers');
  lineNumbers?.addEventListener('change', () => syncSetting('plexiscript_line_numbers', lineNumbers.checked));
  const fontLigatures = document.getElementById('plexiscript-font-ligatures');
  fontLigatures?.addEventListener('change', () => syncSetting('plexiscript_font_ligatures', fontLigatures.checked));
  const autoSave = document.getElementById('plexiscript-auto-save');
  autoSave?.addEventListener('change', () => syncSetting('plexiscript_auto_save', autoSave.checked));
}
