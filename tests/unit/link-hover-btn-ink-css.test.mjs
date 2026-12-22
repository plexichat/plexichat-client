/**
 * Link-hover ink must not repaint button-styled anchors.
 *
 * base/typography.css gives every bare link a hover colour:
 *   a:hover { color: var(--accent-ink-hover); text-decoration: underline; }
 * At specificity (0,1,1) that outbids a button variant's own class rule
 * `.btn-primary { color: var(--color-primary-contrast) }` at (0,1,0). On hover
 * the primary fill becomes --accent-hover, and in every dark theme
 * --accent-ink aliases --accent while --accent-ink-hover aliases --accent-hover
 * -- the ink is literally the fill (1.00:1), so the label vanishes on hover for
 * every `<a class="btn btn-primary">` (error page "Go Home", the data-export
 * download link, the PDF preview download link, the "Open Server" notices).
 * Excluding `.btn` from the bare link rule keeps each variant's declared ink.
 *
 * Scalar CSS-token + numeric contrast assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const typography = strip(read('../../src/css/base/typography.css'));
const buttons = strip(read('../../src/css/components/buttons.css'));
const variables = strip(read('../../src/css/base/variables.css'));

const DARK_THEMES = ['dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Flat rule list (this stylesheet has no nested selectors): prelude + block. */
function allRules(source) {
    const rules = [];
    let i = 0;
    while (i < source.length) {
        const open = source.indexOf('{', i);
        if (open === -1) break;
        const close = source.indexOf('}', open);
        if (close === -1) break;
        const prelude = source.slice(i, open).trim();
        if (prelude && !prelude.startsWith('@')) {
            rules.push({ prelude, block: source.slice(open + 1, close) });
        }
        i = close + 1;
    }
    return rules;
}

function parseSpecificity(selector) {
    let s = selector;
    let a = 0;
    let b = 0;
    let c = 0;
    const add = (spec) => {
        a += spec.a;
        b += spec.b;
        c += spec.c;
    };
    const maxOf = (argList) => {
        const specs = argList.split(',').map((arg) => parseSpecificity(arg.trim()));
        specs.sort((x, y) => x.a - y.a || x.b - y.b || x.c - y.c);
        return specs[specs.length - 1];
    };
    s = s.replace(/:not\(([^()]*)\)/g, (m, arg) => {
        add(maxOf(arg));
        return ' ';
    });
    s = s.replace(/:is\(([^()]*)\)/g, (m, arg) => {
        add(maxOf(arg));
        return ' ';
    });
    s = s.replace(/:where\(([^()]*)\)/g, ' ');
    a += (s.match(/#[\w-]+/g) || []).length;
    b += (s.match(/\.[\w-]+/g) || []).length;
    b += (s.match(/\[[^\]]*\]/g) || []).length;
    b += (s.match(/:(?!:)[\w-]+/g) || []).length;
    c += (s.match(/::[\w-]+/g) || []).length;
    const rest = s
        .replace(/#[\w-]+/g, ' ')
        .replace(/\.[\w-]+/g, ' ')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/::?[\w-]+/g, ' ')
        .replace(/[>+~,()*]/g, ' ');
    for (const token of rest.split(/\s+/)) {
        if (/^[a-zA-Z][\w-]*$/.test(token)) c += 1;
    }
    return { a, b, c };
}

function compareSpecificity(x, y) {
    return x.a - y.a || x.b - y.b || x.c - y.c;
}

/**
 * Match one compound selector (no combinators) against
 * { tag, classes:Set, states:Set }. Returns null when the selector uses a
 * combinator this small matcher does not model.
 */
function matchesCompound(selector, el) {
    const compound = selector.trim();
    if (!compound) return false;
    if (/[\s>+~]/.test(compound.replace(/\([^()]*\)/g, ''))) return null;
    const tag = compound.match(/^[a-zA-Z][\w-]*/);
    if (tag && tag[0].toLowerCase() !== el.tag) return false;
    for (const m of compound.matchAll(/\.([\w-]+)/g)) {
        if (!el.classes.has(m[1])) return false;
    }
    for (const m of compound.matchAll(/#([\w-]+)/g)) {
        if (m[1] !== el.id) return false;
    }
    for (const m of compound.matchAll(/:not\(([^()]*)\)/g)) {
        const args = m[1].split(',').map((s) => s.trim());
        if (args.some((arg) => matchesCompound(arg, el) === true)) return false;
    }
    for (const m of compound.matchAll(/:is\(([^()]*)\)/g)) {
        const args = m[1].split(',').map((s) => s.trim());
        if (!args.some((arg) => matchesCompound(arg, el) === true)) return false;
    }
    for (const m of compound.matchAll(/:where\(([^()]*)\)/g)) {
        const args = m[1].split(',').map((s) => s.trim());
        if (!args.some((arg) => matchesCompound(arg, el) === true)) return false;
    }
    const withoutFunctional = compound
        .replace(/:not\([^()]*\)/g, '')
        .replace(/:is\([^()]*\)/g, '')
        .replace(/:where\([^()]*\)/g, '');
    for (const m of withoutFunctional.matchAll(/:(?!:)([\w-]+)/g)) {
        if (!el.states.has(m[1])) return false;
    }
    return true;
}

function matchesSelector(selector, el) {
    const results = selector.split(',').map((part) => matchesCompound(part, el));
    if (results.some((r) => r === true)) return true;
    if (results.some((r) => r === null)) return null;
    return false;
}

/** CSS token readers over variables.css theme blocks. */
function themeSection(theme) {
    if (theme === null) return variables;
    const start = variables.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variables.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

function readToken(theme, name) {
    for (const section of [themeSection(theme), themeSection(null)]) {
        const m = section.match(new RegExp(`${name}:\\s*([^;]+);`));
        if (m) return m[1].trim();
    }
    return null;
}

function resolveToken(theme, name) {
    let value = readToken(theme, name);
    for (let hops = 0; hops < 5 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = readToken(theme, inner[1]);
    }
    assert.ok(value, `missing token in ${theme}: ${name}`);
    return value;
}

function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const aa = C * Math.cos(hr);
    const bb = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * aa + 0.2158037573 * bb;
    const m_ = L - 0.1055613458 * aa - 0.0638541728 * bb;
    const s_ = L - 0.0894841775 * aa - 1.2914855480 * bb;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
}

function luminance(linear) {
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(x, y) {
    const lx = luminance(oklchToLinearRgb(x));
    const ly = luminance(oklchToLinearRgb(y));
    return (Math.max(lx, ly) + 0.05) / (Math.min(lx, ly) + 0.05);
}

// The real-world element: <a class="btn btn-primary"> in its hover state.
const BTN_ANCHOR = {
    tag: 'a',
    id: null,
    classes: new Set(['btn', 'btn-primary']),
    states: new Set(['hover']),
};

/** Winning `color` declaration for BTN_ANCHOR across typography + buttons. */
function winningHoverColor() {
    const candidates = [];
    const sources = [typography, buttons];
    sources.forEach((source, sourceIndex) => {
        for (const rule of allRules(source)) {
            if (!/(^|[;\s])color\s*:/.test(rule.block)) continue;
            for (const selector of rule.prelude.split(',').map((s) => s.trim())) {
                if (matchesSelector(selector, BTN_ANCHOR) !== true) continue;
                const color = rule.block.match(/(?:^|[;\s])color\s*:\s*([^;]+);/)[1].trim();
                candidates.push({
                    selector,
                    color,
                    spec: parseSpecificity(selector),
                    order: sourceIndex * 1000 + candidates.length,
                });
            }
        }
    });
    assert.ok(candidates.length > 0, 'no colour rule matches a primary button anchor');
    candidates.sort((x, y) => compareSpecificity(x.spec, y.spec) || x.order - y.order);
    return candidates[candidates.length - 1];
}

test('the bare link hover rule no longer matches .btn anchors', () => {
    const btnSpec = parseSpecificity('.btn-primary');
    const offenders = allRules(typography)
        .filter((rule) => /(^|[;\s])color\s*:/.test(rule.block))
        .flatMap((rule) => rule.prelude.split(',').map((s) => s.trim()))
        .filter((selector) => matchesSelector(selector, BTN_ANCHOR) === true)
        // A lower-specificity rule loses to the variant and cannot repaint it;
        // on a tie buttons.css is imported after typography, so it still wins.
        .filter((selector) => compareSpecificity(parseSpecificity(selector), btnSpec) > 0);
    assert.deepEqual(
        offenders,
        [],
        'a bare link rule must not outbid a button variant and repaint its label on hover',
    );
});

test('non-vacuity: the old a:hover really outbid .btn-primary and painted ink identical to the hover fill', () => {
    const oldSpec = parseSpecificity('a:hover');
    const btnSpec = parseSpecificity('.btn-primary');
    assert.ok(
        compareSpecificity(oldSpec, btnSpec) > 0,
        'a:hover (0,1,1) must beat .btn-primary (0,1,0) -- that is why it repainted the label',
    );
    assert.equal(matchesSelector('a:hover', BTN_ANCHOR), true);
    for (const theme of DARK_THEMES) {
        const ratio = contrast(
            parseOklch(resolveToken(theme, '--accent-ink-hover')),
            parseOklch(resolveToken(theme, '--accent-hover')),
        );
        assert.ok(ratio < 1.05, `${theme}: old hover ink vs fill was expected to be ~1:1, got ${ratio.toFixed(2)}`);
    }
});

test('primary button hover ink wins the cascade and clears AA on the hover fill in every dark theme', () => {
    const winner = winningHoverColor();
    assert.match(winner.color, /var\(--color-primary-contrast/, 'the variant contrast token must own the hover ink');
    for (const theme of DARK_THEMES) {
        const ink = parseOklch(resolveToken(theme, '--color-primary-contrast'));
        const fill = parseOklch(resolveToken(theme, '--accent-hover'));
        const ratio = contrast(ink, fill);
        assert.ok(ratio >= 4.5, `${theme}: primary hover label is ${ratio.toFixed(2)}:1 on --accent-hover`);
    }
});

test('the link hover rule uses theme tokens only -- no hardcoded hex', () => {
    const hoverRules = allRules(typography).filter(
        (rule) => /(^|[ ,])a(?![\w-])/.test(rule.prelude) && rule.prelude.includes(':hover') && /color\s*:/.test(rule.block),
    );
    assert.equal(hoverRules.length, 1, 'expected exactly one bare link hover colour rule');
    assert.doesNotMatch(
        hoverRules[0].block,
        /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\(/i,
        'the hover ink must stay on theme tokens',
    );
    assert.match(hoverRules[0].block, /color:\s*var\(--accent-ink-hover\)\s*;/);
});
