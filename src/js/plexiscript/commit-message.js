/** Pure validation for PlexiScript's local commit-message input. */
export var MAX_COMMIT_MESSAGE_LENGTH = 200;
export function validateCommitMessage(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return { valid: false, error: 'Enter a commit message.' };
    if (text.length > MAX_COMMIT_MESSAGE_LENGTH) {
        return { valid: false, error: 'Commit message must be ' + MAX_COMMIT_MESSAGE_LENGTH + ' characters or fewer.' };
    }
    var singleLine = text.replace(/[\r\n\t]+/g, ' ').trim();
    if (!singleLine) return { valid: false, error: 'Enter a commit message.' };
    return { valid: true, message: singleLine };
}
export function commitSummary(message, fileCount) {
    var n = Math.max(0, Number(fileCount) || 0);
    return String(message || 'Snapshot') + ' \u00b7 ' + n + (n === 1 ? ' file' : ' files');
}
export default { MAX_COMMIT_MESSAGE_LENGTH, validateCommitMessage, commitSummary };
