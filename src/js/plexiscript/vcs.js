/**
 * Pure local version-control helpers for PlexiScript.
 *
 * Commits are lightweight line-snapshot objects held in the artifact payload
 * (a "local git"): each commit stores the file content plus a message and
 * timestamp, and diffs/restores operate over a project's files. Dependency-free
 * so the diff logic can be unit-tested in isolation.
 */

const MAX_COMMITS = 50;

/**
 * Compute the minimal single-range replacement that turns `oldText` into
 * `newText` (common prefix/suffix retained). Returns
 * `{index, length, text}` or null when the strings are identical. This is the
 * op shape the live-collaboration fabric ships on each local edit.
 */
export function diffReplaceOp(oldText, newText) {
    const a = String(oldText == null ? '' : oldText);
    const b = String(newText == null ? '' : newText);
    if (a === b) return null;
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let aEnd = a.length;
    let bEnd = b.length;
    while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) {
        aEnd--;
        bEnd--;
    }
    return { index: start, length: aEnd - start, text: b.slice(start, bEnd) };
}

/**
 * Diff two strings into a unified-style line diff.
 * @returns {Array<{type:'add'|'del'|'ctx', line:string, num?:number}>}
 */
export function diffLines(oldText, newText) {
    const a = String(oldText == null ? '' : oldText).split('\n');
    const b = String(newText == null ? '' : newText).split('\n');
    // Myers-style LCS on lines (bounded).
    const n = a.length;
    const m = b.length;
    if (n * m > 2_000_000) return coarseLineDiff(a, b);
    const dp = new Uint32Array((n + 1) * (m + 1));
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            dp[i * (m + 1) + j] = a[i - 1] === b[j - 1]
                ? dp[(i - 1) * (m + 1) + j - 1] + 1
                : Math.max(dp[(i - 1) * (m + 1) + j], dp[i * (m + 1) + j - 1]);
        }
    }
    const ops = [];
    let i = n;
    let j = m;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
            ops.push({ type: 'ctx', line: a[i - 1], num: i });
            i--; j--;
        } else if (j > 0 && (i === 0 || dp[i * (m + 1) + j - 1] >= dp[(i - 1) * (m + 1) + j])) {
            ops.push({ type: 'add', line: b[j - 1], num: j });
            j--;
        } else {
            ops.push({ type: 'del', line: a[i - 1], num: i });
            i--;
        }
    }
    return ops.reverse();
}

function coarseLineDiff(a, b) {
    const ops = [];
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    for (let k = 0; k < start; k++) ops.push({ type: 'ctx', line: a[k], num: k + 1 });
    const aEnd = a.length - 1;
    const bEnd = b.length - 1;
    for (let k = a.length - 1, l = b.length - 1; k >= start && l >= start && a[k] === b[l]; k--, l--) {
        // suffix matching handled below
    }
    let sA = a.length - 1;
    let sB = b.length - 1;
    while (sA >= start && sB >= start && a[sA] === b[sB]) { sA--; sB--; }
    for (let k = start; k <= sA; k++) ops.push({ type: 'del', line: a[k], num: k + 1 });
    for (let k = start; k <= sB; k++) ops.push({ type: 'add', line: b[k], num: k + 1 });
    for (let k = sA + 1; k < a.length; k++) ops.push({ type: 'ctx', line: a[k], num: k + 1 });
    void aEnd; void bEnd;
    return ops;
}

/**
 * Render a line diff as plain text (unified-style with +/- prefixes).
 */
export function renderDiffText(ops) {
    return (ops || [])
        .map((op) => (op.type === 'add' ? '+ ' : op.type === 'del' ? '- ' : '  ') + op.line)
        .join('\n');
}

/**
 * Build a commit object.
 * @returns {Object} { id, message, timestamp, files: [{name, content}] }
 */
export function createCommit(message, files) {
    return {
        id: 'c' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        message: String(message == null ? '' : message).slice(0, 200) || 'Commit',
        timestamp: Date.now(),
        files: (files || []).map((f) => ({ name: f.name, content: f.content })),
    };
}

/**
 * Add a commit to the bounded history (newest first).
 * @returns {Array} the new commit list.
 */
export function pushCommit(commits, commit) {
    return [commit].concat(commits || []).slice(0, MAX_COMMITS);
}

/**
 * Validate a commit payload loaded from disk (sanitize sizes/count).
 */
export function sanitizeCommits(commits) {
    if (!Array.isArray(commits)) return [];
    return commits.slice(0, MAX_COMMITS).map((c) => ({
        id: typeof c?.id === 'string' ? c.id.slice(0, 64) : '',
        message: String(c?.message || '').slice(0, 200),
        timestamp: Number(c?.timestamp) || 0,
        files: Array.isArray(c?.files)
            ? c.files.slice(0, 200).map((f) => ({
                name: String(f?.name || '').slice(0, 120),
                content: typeof f?.content === 'string' ? f.content.slice(0, 512 * 1024) : '',
            }))
            : [],
    })).filter((c) => c.id);
}

/**
 * Diff one file between two commits (or a commit and a current file).
 * @returns {Array} diff ops for the matching file name.
 */
export function diffFileBetween(oldFiles, newFiles, name) {
    const old = (oldFiles || []).find((f) => f.name === name);
    const next = (newFiles || []).find((f) => f.name === name);
    return diffLines(old ? old.content : '', next ? next.content : '');
}
