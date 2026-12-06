// Shared bounded formatter for PlexiScript local-VCS commit-list timestamps.
//
// renderCommitList() builds one row per commit, and the panel re-renders the
// whole list on every open, commit and restore. Each row used to call
// `Date.prototype.toLocaleString()`, which allocates a fresh
// Intl.DateTimeFormat on every call -- one construction per row, per render.
// The label is a pure function of the instant plus the runtime locale, so
// reusing ui/format.js's bounded formatter cache is safe: only the immutable
// formatter is cached, the timestamp is still passed to .format() on every
// call, so no row can receive another row's label.
import { getDateTimeFormatter } from '../ui/format.js';

export const VCS_COMMIT_TIME_FORMAT_KIND = 'plexiscript-vcs-commit';
// ECMA-402 ToDateTimeOptions("date", "any"): a bare toLocaleString() fills in
// these seven fields as "numeric". This exact bag keeps output byte-for-byte
// identical to the old row-local call in every locale.
export const VCS_COMMIT_TIME_FORMAT_OPTIONS = Object.freeze({
  year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** Format a commit timestamp (Unix ms) exactly as the old per-row call did. */
export function formatVcsCommitTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  return getDateTimeFormatter(VCS_COMMIT_TIME_FORMAT_KIND, VCS_COMMIT_TIME_FORMAT_OPTIONS)
    .format(date);
}
