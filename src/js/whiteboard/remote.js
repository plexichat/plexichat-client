// Pure sanitizers for untrusted whiteboard ops received over the WebSocket.
//
// A `.plexiboard` import is filtered through `sanitizeBoard()` in the owning
// manager (bounded arrays, finite coordinates, capped text, image allow-list).
// Live remote ops used to bypass every one of those checks and were pushed
// straight into `state`, so a single peer could:
//   - flood a board with unbounded shapes/text/notes/strokes,
//   - send a stroke with an enormous `points` array (replayStrokes walks every
//     point of every stroke on each redraw -> CPU/memory DoS),
//   - inject non-finite coordinates or oversized text payloads.
//
// These helpers apply the same class of policy at the op boundary. They are
// dependency-free so they can be unit-tested in isolation, and every handler
// in collab.js / templates.js / minimap-notes.js funnels remote data through
// them before it reaches board state.

// Max elements accepted from a single op (a template op inserts a handful).
export const MAX_REMOTE_BATCH = 1000;
// Per-collection ceilings, mirroring the import limits in sanitizeBoard().
export const REMOTE_LIMITS = {
  strokes: 20000,
  shapes: 20000,
  textElements: 20000,
  connectors: 20000,
  frames: 20000,
  notes: 500,
};
export const MAX_STROKE_POINTS = 5000;
export const MAX_TEXT_LENGTH = 5000;
export const MAX_ID_LENGTH = 128;
// A remote `groups` op ships a whole array of group records. The group count
// used to be capped with a bare .slice(0, 500), but each record's `childIds`
// was forwarded verbatim: one op could carry 500 groups each holding a
// multi-megabyte array, and a non-array `childIds` later threw in
// applyRemoteDelete()/marquee.js. Apply the same per-field bounds as frames.
export const MAX_REMOTE_GROUPS = 500;
// Live cursor / presence ops are untrusted too. Unlike the board collections
// above they had no ceiling at all: a peer could churn unique actor ids to
// grow `state.peers` / `state.participants` without limit, push a megabyte-long
// name into `measureText()` on every cursor frame, and set an arbitrary string
// (`url(https://attacker/track.gif)`) straight into an inline `style.background`
// CSS sink on the participant chips.
export const MAX_REMOTE_COLLABORATORS = 128;
export const MAX_COLLAB_NAME_LENGTH = 80;
export const MAX_COORD = 1e6;
export const MAX_DIM = 20000;
export const MAX_COLOR_LENGTH = 64;

// Hex (#rgb .. #rrggbbaa) and rgb()/rgba() cover every colour the board's own
// templates and palette generate. Rejecting anything else keeps script-ish or
// CSS-injection strings out of colour sinks without weakening legitimate ops.
const SAFE_COLOR_RE =
  /^#[0-9a-fA-F]{3,8}$|^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/;
const SHAPE_TYPES = new Set([
  "rect", "ellipse", "triangle", "diamond", "hexagon", "star", "cloud",
  "database", "document", "chevron", "arrow", "line",
]);

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function coord(value, fallback = 0) {
  const n = finite(value, fallback);
  return Math.max(-MAX_COORD, Math.min(MAX_COORD, n));
}

function dim(value, fallback = 0) {
  const n = finite(value, fallback);
  return Math.max(0, Math.min(MAX_DIM, n));
}

function safeColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  const s = value.trim();
  if (s.length > MAX_COLOR_LENGTH) return fallback;
  return SAFE_COLOR_RE.test(s) ? s : fallback;
}

function safeFill(value, fallback) {
  if (value === "transparent" || value === "none") return value;
  return safeColor(value, fallback);
}

function safeId(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const id = String(value);
  if (!id || id.length > MAX_ID_LENGTH) return null;
  return id;
}

/** Only scalar, bounded ids are valid collaborator map keys. */
export function safeCollaboratorId(value) {
  return safeId(value);
}

/**
 * Sanitize a live `cursor` / `presence` op before it enters a collaborator map.
 * `fallbackColor` is the locally-derived peer colour and is itself filtered,
 * so only hex/rgb values can reach a canvas fillStyle or a CSS background.
 * No timestamp is set here: the caller stamps `ts` when it actually stores the
 * entry, keeping this helper pure and easy to unit-test.
 */
export function sanitizeRemoteCollaborator(op, actorId, fallbackColor) {
  if (!op || typeof op !== "object" || Array.isArray(op)) return null;
  const id = safeId(op.actor_id != null ? op.actor_id : actorId);
  if (!id) return null;
  const rawName = op.name;
  const name = typeof rawName === "string" && rawName
    ? rawName.slice(0, MAX_COLLAB_NAME_LENGTH)
    : "User " + id;
  return {
    id,
    x: coord(op.x),
    y: coord(op.y),
    color: safeColor(op.color, safeColor(fallbackColor, "#b78bff")),
    name,
  };
}

function width(value, fallback) {
  const n = finite(value, fallback);
  return Math.max(1, Math.min(20, n));
}

function text(value) {
  return typeof value === "string" ? value.slice(0, MAX_TEXT_LENGTH) : "";
}

function endpoint(end) {
  if (!end || typeof end !== "object") return null;
  if (end.fixed && typeof end.fixed === "object") {
    return { fixed: { x: coord(end.fixed.x), y: coord(end.fixed.y) } };
  }
  if (typeof end.shapeId === "string") {
    const anchor =
      end.anchor === "left" || end.anchor === "right" ||
      end.anchor === "top" || end.anchor === "bottom"
        ? end.anchor
        : "auto";
    return { shapeId: end.shapeId.slice(0, MAX_ID_LENGTH), anchor };
  }
  return null;
}

/** Sanitize a remote freehand stroke. Returns null when it carries no usable points. */
export function sanitizeRemoteStroke(op, actorId) {
  if (!op || !Array.isArray(op.points)) return null;
  const points = [];
  for (const p of op.points.slice(0, MAX_STROKE_POINTS)) {
    if (!p || typeof p !== "object" || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) {
      continue;
    }
    points.push({ x: coord(p.x), y: coord(p.y) });
  }
  if (points.length === 0) return null;
  const actor = safeId(op.actor_id != null ? op.actor_id : actorId);
  return {
    points,
    color: safeColor(op.color, "#b78bff"),
    width: width(op.width, 3),
    actor_id: actor || "",
  };
}

/** Sanitize a remote shape (used by shape_update and template ops). */
export function sanitizeRemoteShape(shape) {
  if (!shape || typeof shape !== "object") return null;
  const id = safeId(shape.id);
  if (!id) return null;
  const type = SHAPE_TYPES.has(shape.type) ? shape.type : "rect";
  const size = finite(shape.size, 3);
  return {
    id,
    type,
    x: coord(shape.x),
    y: coord(shape.y),
    w: dim(shape.w),
    h: dim(shape.h),
    color: safeColor(shape.color, "#e6e6e6"),
    fill: safeFill(shape.fill, "transparent"),
    width: Math.max(1, Math.min(20, size)),
  };
}

/** Sanitize a remote text element. */
export function sanitizeRemoteText(el) {
  if (!el || typeof el !== "object") return null;
  const id = safeId(el.id);
  if (!id) return null;
  const size = finite(el.size, 16);
  return {
    id,
    x: coord(el.x),
    y: coord(el.y),
    size: Math.max(8, Math.min(200, size)),
    color: safeColor(el.color, "#e6e6e6"),
    text: text(el.text),
  };
}

/** Sanitize a remote connector; endpoints are fixed points or shape refs. */
export function sanitizeRemoteConnector(c) {
  if (!c || typeof c !== "object") return null;
  const id = safeId(c.id);
  if (!id) return null;
  const from = endpoint(c.from);
  const to = endpoint(c.to);
  if (!from || !to) return null;
  return {
    id,
    from,
    to,
    color: safeColor(c.color, "#36c5ff"),
    width: width(c.width, 2),
  };
}

/** Sanitize a remote frame/section. */
export function sanitizeRemoteFrame(f) {
  if (!f || typeof f !== "object") return null;
  const id = safeId(f.id);
  if (!id) return null;
  const childIds = Array.isArray(f.childIds)
    ? f.childIds.slice(0, MAX_REMOTE_BATCH).map((c) => String(c).slice(0, MAX_ID_LENGTH))
    : [];
  return {
    id,
    x: coord(f.x),
    y: coord(f.y),
    w: dim(f.w),
    h: dim(f.h),
    label: typeof f.label === "string" ? f.label.slice(0, 120) : "Section",
    color: safeColor(f.color, "#7b8cff"),
    fill: safeFill(f.fill, "transparent"),
    childIds,
  };
}

/**
 * Sanitize one record from a remote `groups` op. Groups are the only board
 * collection whose live op was not funnelled through a sanitizer; without this
 * a peer could push an unbounded `childIds` array (memory/CPU DoS on every
 * viewer and every persisted snapshot) or a non-array `childIds` that makes
 * later delete/marquee handlers throw and drop the rest of the gateway frame.
 */
export function sanitizeRemoteGroup(group) {
  if (!group || typeof group !== "object" || Array.isArray(group)) return null;
  const id = safeId(group.id);
  if (!id) return null;
  const childIds = Array.isArray(group.childIds)
    ? group.childIds.slice(0, MAX_REMOTE_BATCH).map((c) => String(c).slice(0, MAX_ID_LENGTH))
    : [];
  return { id, childIds };
}

/** Sanitize a remote comment/note. */
export function sanitizeRemoteNote(n) {
  if (!n || typeof n !== "object") return null;
  const id = safeId(n.id);
  if (!id) return null;
  return {
    id,
    x: coord(n.x),
    y: coord(n.y),
    text: text(n.text),
    author: typeof n.author === "string" ? n.author.slice(0, 80) : "",
    ts: finite(n.ts, 0),
    color: safeColor(n.color, "#ffd166"),
    resolved: n.resolved === true,
  };
}

/** Sanitize the two element arrays carried by a remote `template` op. */
export function sanitizeRemoteTemplate(op) {
  const rawShapes = op && Array.isArray(op.shapes) ? op.shapes : [];
  const rawText = op && Array.isArray(op.text_elements) ? op.text_elements : [];
  return {
    shapes: rawShapes
      .slice(0, MAX_REMOTE_BATCH)
      .map(sanitizeRemoteShape)
      .filter(Boolean),
    text_elements: rawText
      .slice(0, MAX_REMOTE_BATCH)
      .map(sanitizeRemoteText)
      .filter(Boolean),
  };
}
