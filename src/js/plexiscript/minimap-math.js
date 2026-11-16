/** Pure geometry helpers for the clickable PlexiScript minimap. */
export function clamp01(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1, n));
}
export function scrollTopFromRatio(ratio, scrollHeight, clientHeight) {
    const max = Math.max(0, Number(scrollHeight) - Number(clientHeight));
    return clamp01(ratio) * (Number.isFinite(max) ? max : 0);
}
export function ratioFromScrollTop(scrollTop, scrollHeight, clientHeight) {
    const max = Math.max(1, Number(scrollHeight) - Number(clientHeight));
    const top = Number(scrollTop);
    return clamp01((Number.isFinite(top) ? top : 0) / max);
}
export function lineFromRatio(ratio, lineCount) {
    const lines = Math.max(1, Math.floor(Number(lineCount) || 1));
    return Math.max(1, Math.min(lines, Math.floor(clamp01(ratio) * lines) + 1));
}
export function viewportRect(scrollTop, scrollHeight, clientHeight, codeHeight) {
    const total = Math.max(0, Number(codeHeight) || 0);
    const ratioTop = ratioFromScrollTop(scrollTop, scrollHeight, clientHeight);
    const ratioH = Math.max(0, Number(clientHeight)) / Math.max(1, Number(scrollHeight) || 1);
    return { top: ratioTop * total, height: Math.max(10, Math.min(total || 10, ratioH * total)) };
}
export default { clamp01, scrollTopFromRatio, ratioFromScrollTop, lineFromRatio, viewportRect };
