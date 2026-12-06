/**
 * PlexiBoard adapter for the universal PlexiSuite home.
 *
 * Converts a raw whiteboard artifact list into the shared `SuiteHomeItem`
 * shape, grouped into the recent/pinned/shared sections the suite home renders.
 * Capability state comes from the registry resolver so the universal home and
 * the PlexiBoard home gate on exactly the same rules.
 */

import { normalizeBoard, boardTimestamp } from '../apps/plexiboard/boards.js';
import { resolveAppCapability } from '../registry/capability.js';

export const BOARD_APP_ID = 'plexiboard';
export const BOARD_ARTIFACT_TYPE = 'whiteboard';

/** Map one normalized board to a SuiteHomeItem. */
export function boardToSuiteHomeItem(board) {
    const normalized = normalizeBoard(board);
    if (!normalized) return null;
    return {
        id: String(normalized.id),
        appId: BOARD_APP_ID,
        artifactType: BOARD_ARTIFACT_TYPE,
        title: normalized.title,
        summary: normalized.summary,
        updatedAt: normalized.updatedAt,
        ownerId: normalized.ownerId === null ? null : String(normalized.ownerId),
        pinned: normalized.pinned,
        shared: normalized.shared,
        capabilityState: normalized.capabilityState,
    };
}

/**
 * Build grouped suite-home items for boards. Items may appear in more than one
 * section (a pinned shared board is both recent and shared). Each section is
 * sorted newest-first using the shared board timestamp parser.
 */
export function buildBoardHomeSections(boards = []) {
    const items = (Array.isArray(boards) ? boards : [])
        .map(boardToSuiteHomeItem)
        .filter(Boolean);
    const byRecent = (a, b) => boardTimestamp(b.updatedAt) - boardTimestamp(a.updatedAt);
    return {
        recent: [...items].sort(byRecent),
        pinned: items.filter((item) => item.pinned).sort(byRecent),
        shared: items.filter((item) => item.shared).sort(byRecent),
    };
}

/**
 * Capability descriptor for the PlexiBoard section of the universal home.
 * @param {{availability?: string, state?: string, message?: string, flags?: Record<string, boolean>}} [overlay]
 */
export function boardHomeCapability(overlay = {}) {
    return resolveAppCapability(BOARD_APP_ID, overlay);
}

/**
 * Whether the universal home should offer the board quick-create affordance.
 * Takes both the capability overlay and the config-driven scope list.
 */
export function canQuickCreateBoard(overlay = {}, supportedScopes = []) {
    const capability = boardHomeCapability(overlay);
    if (!capability.allowed) return false;
    const scopes = Array.isArray(supportedScopes) ? supportedScopes : [];
    return scopes.length === 0 || scopes.includes('conversation') || scopes.includes('server');
}
