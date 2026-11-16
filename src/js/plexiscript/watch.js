/** Safe watch-expression evaluator for the PlexiScript debugger (no eval). */
function resolvePath(expr, vars) {
    var parts = String(expr).split('.');
    var cur = vars;
    for (var i = 0; i < parts.length; i++) {
        if (cur == null || typeof cur !== 'object') return { ok: false, error: 'Cannot read "' + parts[i] + '"' };
        if (!Object.prototype.hasOwnProperty.call(cur, parts[i])) return { ok: false, error: parts[i] + ' is not defined' };
        cur = cur[parts[i]];
    }
    return { ok: true, value: cur };
}
function splitTopLevel(expr, operators) {
    for (var oi = 0; oi < operators.length; oi++) {
        var op = operators[oi];
        var depth = 0; var quote = null;
        for (var i = 0; i <= expr.length - op.length; i++) {
            var ch = expr[i];
            if (quote) { if (ch === quote && expr[i - 1] !== '\\') quote = null; continue; }
            if (ch === '"' || ch === "'") { quote = ch; continue; }
            if (ch === '(' || ch === '[' || ch === '{') { depth += 1; continue; }
            if (ch === ')' || ch === ']' || ch === '}') { depth -= 1; continue; }
            if (depth === 0 && expr.slice(i, i + op.length) === op) {
                var prev = expr.slice(0, i).trim();
                if ((op === '-' || op === '+') && (!prev || /[+\-*/%(,]$/.test(prev))) continue;
                return { op: op, left: expr.slice(0, i), right: expr.slice(i + op.length) };
            }
        }
    }
    return null;
}
function applyOperator(op, a, b) {
    switch (op) {
        case '+': return { ok: true, value: Number(a) + Number(b) };
        case '-': return { ok: true, value: Number(a) - Number(b) };
        case '*': return { ok: true, value: Number(a) * Number(b) };
        case '/': return Number(b) === 0 ? { ok: false, error: 'Division by zero' } : { ok: true, value: Number(a) / Number(b) };
        case '%': return Number(b) === 0 ? { ok: false, error: 'Division by zero' } : { ok: true, value: Number(a) % Number(b) };
        case '===': return { ok: true, value: a === b };
        case '!==': return { ok: true, value: a !== b };
        case '==': return { ok: true, value: a == b };
        case '!=': return { ok: true, value: a != b };
        case '<': return { ok: true, value: a < b };
        case '>': return { ok: true, value: a > b };
        case '<=': return { ok: true, value: a <= b };
        case '>=': return { ok: true, value: a >= b };
        case '&&': return { ok: true, value: !!a && !!b };
        case '||': return { ok: true, value: !!a || !!b };
        default: return { ok: false, error: 'Unknown operator ' + op };
    }
}
function evaluate(expr, vars) {
    var text = String(expr == null ? '' : expr).trim();
    if (!text) return { ok: false, error: 'Empty expression' };
    if (text[0] === '(' && text[text.length - 1] === ')') return evaluate(text.slice(1, -1), vars);
    var groups = [['||'], ['&&'], ['===', '!==', '==', '!=', '<=', '>=', '<', '>'], ['+', '-'], ['*', '/', '%']];
    for (var g = 0; g < groups.length; g++) {
        var split = splitTopLevel(text, groups[g]);
        if (!split) continue;
        var a = evaluate(split.left, vars); if (!a.ok) return a;
        var b = evaluate(split.right, vars); if (!b.ok) return b;
        return applyOperator(split.op, a.value, b.value);
    }
    if (text === 'true') return { ok: true, value: true };
    if (text === 'false') return { ok: true, value: false };
    if (text === 'null') return { ok: true, value: null };
    if (text === 'undefined') return { ok: true, value: undefined };
    if (/^-?\d+(\.\d+)?$/.test(text)) return { ok: true, value: Number(text) };
    if (/^"(?:[^"\\]|\\.)*"$/.test(text) || /^'(?:[^'\\]|\\.)*'$/.test(text)) return { ok: true, value: text.slice(1, -1) };
    if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(text)) return resolvePath(text, vars);
    return { ok: false, error: 'Unsupported expression' };
}
export function evaluateWatchExpression(expr, vars) {
    var snapshot = vars && typeof vars === 'object' ? vars : {};
    try { return evaluate(expr, snapshot); }
    catch (e) { return { ok: false, error: e && e.message ? e.message : 'Evaluation failed' }; }
}
export function formatWatchValue(value) {
    if (value === undefined) return 'undefined';
    if (value === null) return 'null';
    if (typeof value === 'string') return JSON.stringify(value);
    if (typeof value === 'object') { try { return JSON.stringify(value); } catch { return '[object]'; } }
    return String(value);
}
export default { evaluateWatchExpression, formatWatchValue };
