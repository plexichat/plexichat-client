import { clearFieldError, flagFieldError } from '../../app/form-field-errors.js';
import { validatePlexiscribeAutoSave } from './validate-auto-save.js';

function syncSetting(key, value) {
  const payload = {};
  payload[key] = value;
  if (window.PlexiAPI && window.PlexiAPI.updateSettings) {
    window.PlexiAPI.updateSettings(payload).catch(e => console.warn('Settings sync failed:', e));
  }
}

function applyPlexiscribeSetting(key, value) {
  const map = {
    plexiscribe_dark_mode: 'plexiscribe-dark-mode',
    plexiscribe_show_ruler: 'plexiscribe-show-ruler',
    plexiscribe_spell_check: 'plexiscribe-spell-check',
    plexiscribe_default_font: 'plexiscribe-default-font',
    plexiscribe_default_font_size: 'plexiscribe-default-font-size',
    plexiscribe_default_zoom: 'plexiscribe-default-zoom',
    plexiscribe_auto_save: 'plexiscribe-auto-save',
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

export async function initPlexiscribeSettings() {
  // Keep the inline error local to this init cycle so a stale message cannot
  // survive an account switch (cloud settings are reloaded per account). The
  // shared helper also drops any aria-invalid/description and correction
  // listener left behind by a previous cycle.
  clearFieldError('plexiscribe-auto-save', 'plexiscribe-auto-save-error');

  try {
    if (window.PlexiAPI && window.PlexiAPI.getSettings) {
      const result = await window.PlexiAPI.getSettings();
      const settings = result?.settings || {};
      Object.entries({
        plexiscribe_dark_mode: settings.plexiscribe_dark_mode,
        plexiscribe_show_ruler: settings.plexiscribe_show_ruler,
        plexiscribe_spell_check: settings.plexiscribe_spell_check,
        plexiscribe_default_font: settings.plexiscribe_default_font,
        plexiscribe_default_font_size: settings.plexiscribe_default_font_size,
        plexiscribe_default_zoom: settings.plexiscribe_default_zoom,
        plexiscribe_auto_save: settings.plexiscribe_auto_save,
      }).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          applyPlexiscribeSetting(key, value);
        }
      });
    }
  } catch (e) {
    console.warn('Failed to load plexiscribe settings:', e);
  }

  const darkMode = document.getElementById('plexiscribe-dark-mode');
  darkMode?.addEventListener('change', () => syncSetting('plexiscribe_dark_mode', darkMode.checked));
  const showRuler = document.getElementById('plexiscribe-show-ruler');
  showRuler?.addEventListener('change', () => syncSetting('plexiscribe_show_ruler', showRuler.checked));
  const spellCheck = document.getElementById('plexiscribe-spell-check');
  spellCheck?.addEventListener('change', () => syncSetting('plexiscribe_spell_check', spellCheck.checked));
  const defaultFont = document.getElementById('plexiscribe-default-font');
  defaultFont?.addEventListener('change', () => syncSetting('plexiscribe_default_font', defaultFont.value));
  const defaultFontSize = document.getElementById('plexiscribe-default-font-size');
  defaultFontSize?.addEventListener('change', () => syncSetting('plexiscribe_default_font_size', defaultFontSize.value));
  const defaultZoom = document.getElementById('plexiscribe-default-zoom');
  defaultZoom?.addEventListener('change', () => syncSetting('plexiscribe_default_zoom', defaultZoom.value));
  const autoSave = document.getElementById('plexiscribe-auto-save');
  autoSave?.addEventListener('change', () => {
    const validation = validatePlexiscribeAutoSave(autoSave.value);
    if (!validation.ok) {
      // Announce through the same assertive-alert path as the settings edit
      // modal (b87af379): role=alert, aria-live=assertive, aria-invalid,
      // aria-describedby and focus, cleared on the first correction.
      flagFieldError('plexiscribe-auto-save', 'plexiscribe-auto-save-error', validation.error);
      return;
    }
    clearFieldError('plexiscribe-auto-save', 'plexiscribe-auto-save-error');
    syncSetting('plexiscribe_auto_save', validation.value);
  });
}
