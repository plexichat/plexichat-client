import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Many modules reach optional collaborators through a bare global guarded by
// `typeof name === 'function'`. That guard is safe but silent: if no bridge
// ever assigns `window.name`, the call is skipped and the feature degrades
// with no error. Two shipped instances were `showUserProfile` (the voice
// participant "View Profile" item did nothing) and `showReportUserModal`
// (the member context menu always showed its "unavailable" toast).
//
// This ratchet records the property every such guard must satisfy: the name
// is either a real binding in the file (declaration, import, parameter,
// destructuring, class/object method), a `window`/`globalThis` reference in
// the same file, or assigned to `window`/`globalThis` anywhere in the tree.
// Anything else is a dead guard and fails the run.

const SRC = fileURLToPath(new URL('../../src/js', import.meta.url));

// Browser globals that legitimately have no project bridge. Keep this list
// tiny and justified -- every entry is a hole in the gate.
const ALLOWED_BROWSER_GLOBALS = new Set([
    'structuredClone',
]);

function jsFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return jsFiles(full);
        return entry.name.endsWith('.js') ? [full] : [];
    });
}

function collectGloballyAssigned(sources) {
    const assigned = new Set();
    for (const source of sources.values()) {
        for (const match of source.matchAll(/(?:window|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) {
            assigned.add(match[1]);
        }
        for (const match of source.matchAll(/Object\.assign\(\s*(?:window|globalThis)\s*,\s*\{([\s\S]*?)\}\s*\)/g)) {
            for (const key of match[1].matchAll(/([A-Za-z_$][\w$]*)\s*[,:]/g)) {
                assigned.add(key[1]);
            }
        }
    }
    return assigned;
}

// Every way a bare name can become a real binding inside one module.
function collectLocalNames(source) {
    const names = new Set();
    for (const match of source.matchAll(/import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g)) {
        for (const token of match[1].matchAll(/[A-Za-z_$][\w$]*/g)) names.add(token[0]);
    }
    for (const match of source.matchAll(/\b(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) {
        names.add(match[1]);
    }
    // Destructuring with a bracket-balanced scan: a default like `fields = []`
    // used to end the match early, so a later `validate = null` in the same
    // pattern read as a bare global guard when it is a real parameter.
    for (const match of source.matchAll(/\b(?:const|let|var)\s*([{[])/g)) {
        const open = match[1];
        const close = open === "{" ? "}" : "]";
        const start = match.index + match[0].length - 1;
        let depth = 0;
        for (let index = start; index < source.length; index++) {
            if (source[index] === open) depth++;
            else if (source[index] === close) {
                depth--;
                if (depth !== 0) continue;
                // Only a declaration: `const {...} = expr`, not an object literal.
                if (!/^\s*=(?!=)/.test(source.slice(index + 1))) break;
                const body = source.slice(start + 1, index);
                for (const token of body.matchAll(/[A-Za-z_$][\w$]*/g)) names.add(token[0]);
                break;
            }
        }
    }
    for (const match of source.matchAll(/\bfunction\s*[\w$]*\s*\(([^)]*)\)/g)) {
        for (const token of match[1].matchAll(/[A-Za-z_$][\w$]*/g)) names.add(token[0]);
    }
    for (const match of source.matchAll(/\(([^()]*)\)\s*=>/g)) {
        for (const token of match[1].matchAll(/[A-Za-z_$][\w$]*/g)) names.add(token[0]);
    }
    // Class/object method definitions and their parameters, e.g.
    // ``loadMessages(channelId, renderCallback, scrollCallback) {``.
    for (const match of source.matchAll(/^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm)) {
        names.add(match[1]);
        for (const token of match[2].matchAll(/[A-Za-z_$][\w$]*/g)) names.add(token[0]);
    }
    // Any explicit `window.name` / `globalThis.name` reference resolves the
    // name for this module (e.g. a route that checks the bridge first).
    for (const match of source.matchAll(/(?:window|globalThis)\.([A-Za-z_$][\w$]*)/g)) {
        names.add(match[1]);
    }
    return names;
}

function unresolvedGuards() {
    const files = jsFiles(SRC);
    const sources = new Map(files.map((file) => [file, fs.readFileSync(file, 'utf8')]));
    const globallyAssigned = collectGloballyAssigned(sources);
    const offenders = [];

    for (const [file, source] of sources) {
        const locals = collectLocalNames(source);
        for (const match of source.matchAll(/typeof\s+([A-Za-z_$][\w$]*)\s*===?\s*['"]function['"]/g)) {
            const name = match[1];
            if (globallyAssigned.has(name)) continue;
            if (ALLOWED_BROWSER_GLOBALS.has(name)) continue;
            if (locals.has(name)) continue;
            offenders.push(`${path.relative(SRC, file)}: ${name}`);
        }
    }
    return offenders;
}

test('every bare typeof-function guard resolves to a binding or a window bridge', () => {
    const offenders = unresolvedGuards();
    assert.deepEqual(
        offenders,
        [],
        'Bare `typeof name === \'function\'` guards with no bridge are dead and ' +
            'silently skip their feature. Assign the implementation to window ' +
            '(or import/declare it in the file):\n' + offenders.join('\n'),
    );
});

test('the audit recognises the global bridges it relies on', () => {
    // Guard against a future refactor that empties the resolver and turns the
    // ratchet above into a no-op: a known bridge must be found.
    const files = jsFiles(SRC);
    const sources = new Map(files.map((file) => [file, fs.readFileSync(file, 'utf8')]));
    const assigned = collectGloballyAssigned(sources);
    for (const name of ['showToast', 'renderMembersList', 'showReportUserModal', 'showUserProfile']) {
        assert.ok(assigned.has(name), `expected window.${name} bridge to be discovered`);
    }
});
