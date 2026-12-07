/** Pure validation + presentation helpers for the VCS commit-message editor. */

export var MAX_COMMIT_MESSAGE_LENGTH = 200;

/**
 * Validate a commit message typed into the workbench.
 * @returns {{valid:boolean, message?:string, error?:string}}
 */
export function validateCommitMessage(raw) {
  var text = String(raw == null ? '' : raw).trim();
  if (!text) return { valid: false, error: 'Enter a commit message.' };
  if (text.length > MAX_COMMIT_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: 'Commit message must be ' + MAX_COMMIT_MESSAGE_LENGTH + ' characters or fewer.',
    };
  }
  var singleLine = text.replace(/[\r\n\t]+/g, ' ').trim();
  if (!singleLine) return { valid: false, error: 'Enter a commit message.' };
  return { valid: true, message: singleLine };
}

/** Counter text shown next to the editor. */
export function commitCounter(raw) {
  var length = String(raw == null ? '' : raw).length;
  return length + '/' + MAX_COMMIT_MESSAGE_LENGTH;
}

/** True when the counter should warn about an over-long message. */
export function isOverLimit(raw) {
  return String(raw == null ? '' : raw).length > MAX_COMMIT_MESSAGE_LENGTH;
}

/** Accessible name for the commit character counter; mirrors commitCounter. */
export function commitCounterLabel(raw) {
  var length = String(raw == null ? '' : raw).length;
  return length + ' of ' + MAX_COMMIT_MESSAGE_LENGTH + ' characters used';
}

/** Summary line shown alongside a commit in the history list. */
export function commitSummary(message, fileCount) {
  var n = Math.max(0, Number(fileCount) || 0);
  return String(message || 'Snapshot') + ' \u00b7 ' + n + (n === 1 ? ' file' : ' files');
}

export default {
  MAX_COMMIT_MESSAGE_LENGTH,
  validateCommitMessage,
  commitCounter,
  commitCounterLabel,
  isOverLimit,
  commitSummary,
};
