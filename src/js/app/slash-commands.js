// Slash-command autocomplete data and DOM-free view-state derivation.
//
// Kept free of `window`/`document` imports on purpose: the popup's decision
// logic (which commands match, and whether an unmatched query should show an
// informational row or close silently) is plain data and can be unit-tested
// without a DOM. listeners-composer.js owns the actual DOM rendering.

export const SLASH_COMMANDS = [
  { name: '/giphy', description: 'Search and share GIFs', category: 'fun' },
  { name: '/tenor', description: 'Search and share GIFs via Tenor', category: 'fun' },
  { name: '/spoiler', description: 'Send a message as a spoiler', category: 'formatting' },
  { name: '/me', description: 'Write in third person (emote action)', category: 'formatting' },
  { name: '/shrug', description: 'Send a shrug emoticon', category: 'fun' },
  { name: '/tableflip', description: 'Send a tableflip emoticon', category: 'fun' },
  { name: '/unflip', description: 'Send an unflip emoticon', category: 'fun' },
  { name: '/poll', description: 'Create a poll', category: 'interactive' },
  { name: '/snippets', description: 'Insert a saved snippet', category: 'interactive' },
  { name: '/request-bot', description: 'Request a bot be added to this server', category: 'bots' },
  { name: '/help', description: 'Show available commands', category: 'info' },
];

export const SLASH_RESULT_LIMIT = 8;

export const SLASH_MODES = Object.freeze({
  HIDDEN: 'hidden',
  EMPTY: 'empty',
  RESULTS: 'results',
});

/** Commands whose name starts with the query, capped at SLASH_RESULT_LIMIT. */
export function filterSlashCommands(input, commands = SLASH_COMMANDS, limit = SLASH_RESULT_LIMIT) {
  if (typeof input !== 'string' || !input.startsWith('/')) return [];
  const query = input.slice(1).toLowerCase();
  return (commands || [])
    .filter((cmd) => cmd.name.slice(1).startsWith(query))
    .slice(0, Math.max(1, Number(limit) || SLASH_RESULT_LIMIT));
}

/**
 * Pure description of what the autocomplete popup should do for `input`.
 *
 * Modes:
 *   'hidden'  - not a slash query -> no popup
 *   'empty'   - slash query with no matches -> show an informational row
 *   'results' - matches -> show the selectable list
 */
export function getSlashPopupState(input, commands = SLASH_COMMANDS) {
  const isSlashQuery = typeof input === 'string' && input.startsWith('/');
  const results = filterSlashCommands(input, commands);
  if (!isSlashQuery) return { mode: SLASH_MODES.HIDDEN, results };
  // An unmatched slash query keeps the popup open with an informational
  // "No commands found" row instead of closing silently, so a typo is
  // distinguishable from a feature that is not available.
  if (results.length === 0) return { mode: SLASH_MODES.EMPTY, results };
  return { mode: SLASH_MODES.RESULTS, results };
}
