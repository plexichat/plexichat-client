/**
 * Before/after measurement for the settings sessions-list derivation memo.
 *
 * loadSessions() used to run the whole pure derivation inline on every render:
 * for each session it re-parsed the user-agent string (a dozen substring
 * probes) and re-formatted the "last active" timestamp, even though the same
 * session list is rendered repeatedly (initial load, revoke-one, revoke-all,
 * account re-entry). The derivation touches no DOM, so repeated renders over
 * an unchanged list can share one memoized model.
 *
 * Run: node scripts/bench-session-list-memo.mjs
 */
import { parseUserAgent, formatDate } from '../src/js/settings/utils.js';
import {
  SESSION_LIST_MODEL_CACHE_CAP,
  deriveSessionListModel,
  getSessionListModel,
  clearSessionListMemo,
  getSessionListModelStats,
  resetSessionListModelStats,
} from '../src/js/settings/session-list-derive.js';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/119.0.0.0 Safari/537.36',
  'python-requests/2.31.0',
];

function makeSessions(count) {
  const now = 1700000000;
  const sessions = [];
  for (let i = 0; i < count; i += 1) {
    sessions.push({
      id: `s-${i}`,
      current: i === 0,
      user_agent: USER_AGENTS[i % USER_AGENTS.length],
      device: null,
      ip_address: `203.0.113.${i % 255}`,
      ip: null,
      last_activity: now - i * 60,
      last_used: now - i * 60,
    });
  }
  return sessions;
}

/** The exact inline derivation that used to run in loadSessions(). */
function legacyDerive(sessions, stats) {
  return (Array.isArray(sessions) ? sessions : []).map((session) => {
    stats.visits += 1;
    return {
      isCurrent: session.current === true,
      deviceName: parseUserAgent(session.user_agent) || session.device || 'Unknown Device',
      ipText: session.ip_address || session.ip || 'Unknown',
      lastActiveText: formatDate(session.last_activity || session.last_used),
    };
  });
}

function timed(fn, iterations) {
  const start = process.hrtime.bigint();
  for (let i = 0; i < iterations; i += 1) fn(i);
  return Number(process.hrtime.bigint() - start) / 1e6;
}

const sessions = makeSessions(120);
const renders = 2000;

// Warm both paths so JIT compilation does not skew the comparison.
legacyDerive(sessions, { visits: 0 });
clearSessionListMemo();
getSessionListModel(sessions);

const beforeStats = { visits: 0 };
const beforeMs = timed(() => legacyDerive(sessions, beforeStats), renders);

deriveSessionListModel(sessions, { visits: 0 }); // warm the pure path
clearSessionListMemo();
resetSessionListModelStats();
const afterMs = timed(() => {
  const model = getSessionListModel(sessions);
  if (model.rows.length !== sessions.length) throw new Error('missing cached model');
}, renders);
const afterStats = getSessionListModelStats();

const fmt = (n) => n.toLocaleString('en-US');
console.log(`sessions: ${fmt(sessions.length)}, renders: ${fmt(renders)}`);
console.log(`memo cap: ${SESSION_LIST_MODEL_CACHE_CAP} entries`);
console.log(`before: ${fmt(beforeStats.visits)} row derivations, ${beforeMs.toFixed(2)} ms`);
console.log(`after:  ${fmt(afterStats.computations)} model derivations, ${afterMs.toFixed(2)} ms`);
console.log(`derivation reduction: ${(beforeStats.visits / afterStats.computations).toFixed(1)}x`);
console.log(`wall-clock speedup: ${(beforeMs / afterMs).toFixed(1)}x`);
