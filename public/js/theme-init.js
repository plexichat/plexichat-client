/**
 * Theme and layout initialization — runs before page render.
 * Must be loaded as early as possible (first script tag) to prevent
 * flash of incorrect theme or layout.
 *
 * WHY THIS LIVES IN public/js AND NOT src/js
 *
 * This file must be a CLASSIC (parser-blocking) script, not `type="module"`.
 * `type="module"` implies `defer`, which pushes execution behind document
 * parse, so the first paint always used the `:root` dark palette and only then
 * re-resolved the cascade once this ran — a dark -> default -> user-theme flash
 * on every page load.
 *
 * Vite does NOT emit non-module `<script src>` tags as build assets: it leaves
 * the URL untouched, so a classic script referenced from an HTML entry resolves
 * to a path that does not exist in `dist/` and 404s. Referencing this file from
 * `src/js` therefore silently produced an unbuilt, never-executing script.
 * Files under `publicDir` are copied verbatim to the output root and served
 * as-is, which is exactly what a dependency-free IIFE needs. That is also why
 * its siblings (`config-bootstrap.js`, `register-page.js`, `settings-page.js`,
 * `error-page.js`) already live here.
 *
 * Consequence: this file is outside the ESLint `src/js/**` glob. Keep it
 * dependency-free and side-effect-ordered.
 */
(function () {
    // Gate debug logging. The client has ~86 console.log calls; left on, they
    // add noise (and can leak internals) in production. Enable with ?debug or
    // localStorage.plexi-debug = "1".
    var _pcDebug = false;
    try {
        var _pcDebugParams = new URLSearchParams(window.location.search);
        _pcDebug = _pcDebugParams.has("debug")
            || window.localStorage.getItem("plexi-debug") === "1";
    } catch (e) {
        _pcDebug = false;
    }
    if (!_pcDebug) {
        console.log = function () {};
    }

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
        // Darken by walking each channel down ~12%. This previously ADDED 30
        // to every channel despite its comment claiming "slightly darkened",
        // which made hover states lighter than the resting accent and made
        // light-on-hover text lose contrast instead of gain it.
        var rgb = hexToRgb(color);
        return rgb.map(function (value) {
            return Math.max(0, Math.round(value * 0.88)).toString(16).padStart(2, '0');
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

    // Required-state marker for the static .form-group forms: stamp the owning
    // group so its label can carry an asterisk (inputs.css) without a :has()
    // descendant scan on an always-loaded sheet. Native `required` and the
    // ARIA mirror both count - some controls expose only aria-required until
    // their validation handler attaches. Runs on DOM ready; dialogs opened
    // later re-run it through PlexiTheme.markRequiredFormGroups.
    function markRequiredFormGroups(root) {
        var scope = root || document;
        if (!scope.querySelectorAll) return;
        var groups = scope.querySelectorAll('.form-group');
        for (var i = 0; i < groups.length; i += 1) {
            var group = groups[i];
            var control = group.querySelector(
                'input[required], select[required], textarea[required], '
                + 'input[aria-required="true"], select[aria-required="true"], textarea[aria-required="true"]'
            );
            group.classList.toggle('form-group-required', !!control);
        }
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
        markRequiredFormGroups: markRequiredFormGroups,
        isValidServerUrl: isValidServerUrl,
        safeTheme: safeTheme,
        supportsOKLCH: function () {
            return CSS.supports('color', 'oklch(0.5 0.1 180)');
        }
    });
    // localStorage access throws outright in Safari private mode and in any
    // context where storage is blocked by policy. Reading it unguarded aborted
    // this whole IIFE, so the page fell back to whatever CSS happened to
    // define and no theme was ever applied.
    function readStored(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    }
    // localStorage is same-origin but is not trusted input: any other script
    // on the origin (or a browser extension) can plant a value there. Only
    // short, identifier-shaped theme names are meaningful, so reject anything
    // else before it is reflected into the document element's attributes.
    var THEME_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
    function safeTheme(value, fallback) {
        return typeof value === 'string' && THEME_NAME_PATTERN.test(value)
            ? value
            : fallback;
    }
    // The injected runtime config decides where API requests go. This value
    // is published to PLEXICHAT_DEFAULT_SERVER and later concatenated into
    // fetch/navigation targets, so a `javascript:`, `data:`, control-char or
    // protocol-relative (`//host`) value must never be allowed through.
    // Absolute http(s) URLs and same-origin relative paths are both valid.
    function isValidServerUrl(value) {
        if (typeof value !== 'string') return false;
        var candidate = value.trim();
        if (!candidate || /^[\\/]{2}/.test(candidate)) return false;
        for (var i = 0; i < candidate.length; i += 1) {
            var code = candidate.charCodeAt(i);
            if (code < 0x20 || code === 0x7f) return false;
        }
        // For http(s) the URL parser treats a backslash as a slash, so a value
        // such as `https:\evil.example` resolves to `https://evil.example/`.
        // That hides the real host behind a look-alike authority and lets a
        // tampered config or poisoned stored address redirect a credentialed
        // request off-origin. Legitimate server URLs never need a backslash.
        if (candidate.includes('\\')) return false;
        try {
            var base = (window.location && window.location.href)
                ? window.location.href
                : 'https://localhost/';
            var parsed = new URL(candidate, base);
            return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
                && !!parsed.hostname
                && !parsed.username
                && !parsed.password;
        } catch {
            return false;
        }
    }
    var theme = safeTheme(readStored('plexichat-theme'), DEFAULT_THEME);
    var storedAccent = readStored('plexichat-accent');
    var accent = (typeof storedAccent === 'string' && storedAccent.length <= 64)
        ? storedAccent
        : DEFAULT_ACCENT;
    var layoutMode = DEFAULT_LAYOUT_MODE;
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-layout-mode', layoutMode);
    // Mirror the layout mode onto <html> as well as <body>. The design-system
    // rules are written against `body.theme-next`, so the body class is still
    // authoritative, but having the marker on the root means CSS can key off the
    // layout mode before <body> has been parsed.
    applyLayoutClass(document.documentElement, layoutMode);
    applyAccentVariables(accent);
    window.PLEXICHAT_LAYOUT_MODE = layoutMode;
    // Propagate the config-injected runtime values into the window globals
    // every other module reads. Doing it here gives a single source of
    // truth (previously these were set by per-page inline scripts, which
    // could race with module-loaded consumers like app.js / api.js).
    var _pcCfg = window.PLEXICHAT_CONFIG || {};
    if (isValidServerUrl(_pcCfg.serverUrl)) {
        window.PLEXICHAT_DEFAULT_SERVER = _pcCfg.serverUrl.trim();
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
                    if (!el.textContent || el.textContent.indexOf('1.0.0') === -1) {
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

    // Required labels are marked once the static markup is parsed; forms
    // built later are stamped by their owner (openModal re-runs it).
    document.addEventListener('DOMContentLoaded', function () {
        markRequiredFormGroups();
    });
})();
