/**
 * Theme and layout initialization — runs before page render.
 * Must be loaded as early as possible (first script tag) to prevent
 * flash of incorrect theme or layout.
 */
(function () {
    function normalizeHexColor(color) {
        if (typeof color !== 'string') return '#4ade80';
        var normalized = color.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(normalized)) return normalized;
        if (/^#[0-9a-fA-F]{3}$/.test(normalized)) {
            return '#' + normalized.slice(1).split('').map(function (ch) { return ch + ch; }).join('');
        }
        return '#4ade80';
    }
    function hexToRgb(color) {
        var normalized = normalizeHexColor(color);
        return [
            parseInt(normalized.slice(1, 3), 16),
            parseInt(normalized.slice(3, 5), 16),
            parseInt(normalized.slice(5, 7), 16)
        ];
    }
    function getHoverColor(color) {
        // For OKLCH: return a slightly darkened OKLCH string via lightness reduction.
        // We parse the hex, convert to OKLCH lightness, then clamp.
        var rgb = hexToRgb(color);
        return rgb.map(function (value) {
            return Math.min(255, value + 30).toString(16).padStart(2, '0');
        }).reduce(function (result, part) { return result + part; }, '#');
    }
    function getLayoutMode() {
        // Next layout is the sole active view mode.
        return 'next';
    }
    function applyAccentVariables(color, target) {
        var root = target || document.documentElement;
        var normalized = normalizeHexColor(color);
        var rgb = hexToRgb(normalized);
        root.style.setProperty('--accent', normalized);
        root.style.setProperty('--accent-color', normalized);
        root.style.setProperty('--accent-rgb', rgb.join(', '));
        root.style.setProperty('--accent-hover', getHoverColor(normalized));
        root.style.setProperty('--accent-soft', 'rgba(' + rgb.join(', ') + ', 0.16)');
        return normalized;
    }
    function applyLayoutClass(target, layoutMode) {
        if (!target) return layoutMode;
        target.classList.remove('theme-classic', 'theme-next', 'theme-mobile');
        target.classList.remove('layout-classic', 'layout-next', 'layout-mobile');
        // Keep both class families in sync: ``theme-*`` drives the existing
        // CSS selectors, ``layout-*`` is the canonical layout-mode marker
        // asserted by the e2e suite.
        target.classList.add('theme-' + layoutMode);
        target.classList.add('layout-' + layoutMode);
        target.dataset.layoutMode = layoutMode;
        return layoutMode;
    }
    // Single source of truth for default look & feel. Everything else
    // (ui.js loadSavedTheme, settings.js loadSavedTheme, HTML inline
    // scripts) reads from these helpers so the defaults stay in sync.
    var DEFAULT_THEME = 'ocean';
    var DEFAULT_ACCENT = '#54a98c';
    var DEFAULT_LAYOUT_MODE = 'next';

    function getDefaultTheme() {
        return DEFAULT_THEME;
    }
    function getDefaultAccent() {
        return DEFAULT_ACCENT;
    }
    function getDefaultLayoutMode() {
        return DEFAULT_LAYOUT_MODE;
    }

    window.PlexiTheme = Object.assign(window.PlexiTheme || {}, {
        normalizeHexColor: normalizeHexColor,
        applyAccentVariables: applyAccentVariables,
        getHoverColor: getHoverColor,
        getLayoutMode: getLayoutMode,
        applyLayoutClass: applyLayoutClass,
        getDefaultTheme: getDefaultTheme,
        getDefaultAccent: getDefaultAccent,
        getDefaultLayoutMode: getDefaultLayoutMode,
        supportsOKLCH: function () {
            return CSS.supports('color', 'oklch(0.5 0.1 180)');
        }
    });
    var theme = localStorage.getItem('plexichat-theme') || DEFAULT_THEME;
    var accent = localStorage.getItem('plexichat-accent') || DEFAULT_ACCENT;
    var layoutMode = DEFAULT_LAYOUT_MODE;
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-layout-mode', layoutMode);
    applyAccentVariables(accent);
    window.PLEXICHAT_LAYOUT_MODE = layoutMode;
    // Propagate the config-injected runtime values into the window globals
    // every other module reads. Doing it here gives a single source of
    // truth (previously these were set by per-page inline scripts, which
    // could race with module-loaded consumers like app.js / api.js).
    var _pcCfg = window.PLEXICHAT_CONFIG || {};
    if (_pcCfg.serverUrl) {
        window.PLEXICHAT_DEFAULT_SERVER = _pcCfg.serverUrl;
    }
    if (_pcCfg.version) {
        window.PLEXICHAT_VERSION = _pcCfg.version;
    }
    // Apply layout class to body when it's available
    if (document.body) {
        applyLayoutClass(document.body, layoutMode);
    } else {
        document.addEventListener('DOMContentLoaded', function () {
            applyLayoutClass(document.body, layoutMode);
        });
    }

    // Propagate the runtime version from PLEXICHAT_CONFIG into the page
    // (the injected config.js sets PLEXICHAT_CONFIG.version, but most
    // pages also have a .version-badge or data-version attribute that
    // needs the live value). Runs both on first paint and on DOM ready.
    function applyRuntimeVersion() {
        try {
            var cfg = window.PLEXICHAT_CONFIG || {};
            var version = (cfg.version || '').toString();
            if (version) {
                window.PLEXICHAT_VERSION = version;
                document.querySelectorAll('.version-badge').forEach(function (el) {
                    if (!el.textContent || el.textContent.indexOf('1.0-') === -1) {
                        el.textContent = version;
                    }
                });
                document.querySelectorAll('[data-version]').forEach(function (el) {
                    el.setAttribute('data-version', version);
                });
            }
        } catch { /* no-op */ }
    }
    applyRuntimeVersion();
    document.addEventListener('DOMContentLoaded', applyRuntimeVersion);
})();
