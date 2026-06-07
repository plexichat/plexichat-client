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
        root.style.setProperty('--accent-rgb', rgb.join(', '));
        root.style.setProperty('--accent-hover', getHoverColor(normalized));
        root.style.setProperty('--accent-soft', 'rgba(' + rgb.join(', ') + ', 0.16)');
        return normalized;
    }
    function applyLayoutClass(target, layoutMode) {
        if (!target) return layoutMode;
        target.classList.remove('theme-classic', 'theme-next', 'theme-mobile');
        target.classList.add('theme-' + layoutMode);
        target.dataset.layoutMode = layoutMode;
        return layoutMode;
    }
    window.PlexiTheme = Object.assign(window.PlexiTheme || {}, {
        normalizeHexColor: normalizeHexColor,
        applyAccentVariables: applyAccentVariables,
        getHoverColor: getHoverColor,
        getLayoutMode: getLayoutMode,
        applyLayoutClass: applyLayoutClass,
        supportsOKLCH: function () {
            return CSS.supports('color', 'oklch(0.5 0.1 180)');
        }
    });
    var theme = localStorage.getItem('plexichat-theme') || 'dark';
    var accent = localStorage.getItem('plexichat-accent') || '#00e6b3';
    var layoutMode = getLayoutMode();
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-layout-mode', layoutMode);
    applyAccentVariables(accent);
    window.PLEXICHAT_LAYOUT_MODE = layoutMode;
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
        } catch (_) { /* no-op */ }
    }
    applyRuntimeVersion();
    document.addEventListener('DOMContentLoaded', applyRuntimeVersion);
})();
