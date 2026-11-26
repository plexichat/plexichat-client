/**
 * Pure SVG serialization for the PlexiBoard whiteboard.
 *
 * Converts the board's vector model (strokes, shapes, text elements) into an
 * SVG document string. Deliberately dependency-free and deterministic so it can
 * be unit-tested in isolation. Every coordinate is coerced to a finite number,
 * every color is allow-listed, and every text node is XML-escaped, so untrusted
 * board data cannot inject markup into the exported document.
 */

const DEFAULT_STROKE_COLOR = "#e6e6e6";
const DEFAULT_BACKGROUND = "#1a1a2e";
const DEFAULT_FONT = "Inter, sans-serif";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const RGB_COLOR_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(?:0|1|0?\.\d+))\s*\)$/;

function escapeXml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  const s = value.trim();
  if (HEX_COLOR_RE.test(s) || RGB_COLOR_RE.test(s)) return s;
  return fallback;
}

function safeFill(value, fallback) {
  if (value == null) return fallback;
  const s = String(value).trim();
  if (s === "none") return "none";
  if (s === "transparent") return "none";
  return safeColor(s, fallback);
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function strokePolyline(stroke) {
  const pts = stroke.points || [];
  if (pts.length === 0) return null;
  const coords = pts
    .map((p) => num(p.x, 0) + "," + num(p.y, 0))
    .join(" ");
  const color = safeColor(stroke.color, DEFAULT_STROKE_COLOR);
  const width = num(stroke.width, 3);
  return (
    '<polyline points="' + coords + '" fill="none" stroke="' + color +
    '" stroke-width="' + width +
    '" stroke-linecap="round" stroke-linejoin="round"/>'
  );
}

function shapeElement(shape) {
  const color = safeColor(shape.color, DEFAULT_STROKE_COLOR);
  const width = num(shape.width, 3);
  const x = num(shape.x, 0);
  const y = num(shape.y, 0);
  const w = num(shape.w, 0);
  const h = num(shape.h, 0);
  switch (shape.type) {
    case "ellipse":
      return (
        '<ellipse cx="' + (x + w / 2) + '" cy="' + (y + h / 2) +
        '" rx="' + Math.max(1, w / 2) + '" ry="' + Math.max(1, h / 2) +
        '" fill="' + safeFill(shape.fill, "none") + '" stroke="' + color +
        '" stroke-width="' + width + '"/>'
      );
    case "arrow": {
      const line =
        '<line x1="' + x + '" y1="' + y + '" x2="' + (x + w) +
        '" y2="' + (y + h) + '" stroke="' + color +
        '" stroke-width="' + width + '"/>';
      const angle = Math.atan2(h, w);
      const head = Math.max(8, width * 3);
      const x2 = x + w;
      const y2 = y + h;
      const tip =
        '<polygon points="' +
        x2 + "," + y2 + " " +
        (x2 - head * Math.cos(angle - Math.PI / 6)) + "," +
        (y2 - head * Math.sin(angle - Math.PI / 6)) + " " +
        (x2 - head * Math.cos(angle + Math.PI / 6)) + "," +
        (y2 - head * Math.sin(angle + Math.PI / 6)) +
        '" fill="' + color + '" stroke="' + color + '"/>';
      return line + tip;
    }
    case "line":
      return (
        '<line x1="' + x + '" y1="' + y + '" x2="' + (x + w) +
        '" y2="' + (y + h) + '" stroke="' + color +
        '" stroke-width="' + width + '"/>'
      );
    case "triangle": {
      const pts = [
        x + w / 2 + "," + y,
        x + w + "," + (y + h),
        x + "," + (y + h),
      ].join(" ");
      return (
        '<polygon points="' + pts + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>'
      );
    }
    case "diamond": {
      const pts = [
        x + w / 2 + "," + y,
        x + w + "," + (y + h / 2),
        x + w / 2 + "," + (y + h),
        x + "," + (y + h / 2),
      ].join(" ");
      return (
        '<polygon points="' + pts + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>'
      );
    }
    case "hexagon": {
      const hx = w / 4;
      const pts = [
        (x + hx) + "," + y,
        (x + w - hx) + "," + y,
        (x + w) + "," + (y + h / 2),
        (x + w - hx) + "," + (y + h),
        (x + hx) + "," + (y + h),
        x + "," + (y + h / 2),
      ].join(" ");
      return (
        '<polygon points="' + pts + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>'
      );
    }
    case "star": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const outer = Math.max(1, Math.min(w, h) / 2);
      const inner = outer * 0.45;
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push((cx + r * Math.cos(a)) + "," + (cy + r * Math.sin(a)));
      }
      return (
        '<polygon points="' + pts.join(" ") + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>'
      );
    }
    case "cloud": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r = Math.max(1, Math.min(w, h) / 3.2);
      const circles = [
        (cx - r * 0.9) + "," + (cy + r * 0.2) + "," + (r * 0.8),
        cx + "," + (cy - r * 0.5) + "," + (r * 0.9),
        (cx + r * 0.9) + "," + (cy + r * 0.2) + "," + (r * 0.8),
        cx + "," + (cy + r * 0.7) + "," + (r * 0.9),
      ];
      const fill = safeFill(shape.fill, "none");
      return (
        circles.map((c) => {
          const parts = c.split(",");
          return '<circle cx="' + parts[0] + '" cy="' + parts[1] +
            '" r="' + parts[2] + '" fill="' + fill + '" stroke="' + color +
            '" stroke-width="' + width + '"/>';
        }).join("")
      );
    }
    case "database": {
      const top = Math.min(h / 4, 24);
      const body =
        '<path d="M ' + x + ' ' + (y + top) + ' L ' + x + ' ' + (y + h - top) +
        ' A ' + (w / 2) + ' ' + top + ' 0 0 0 ' + (x + w) + ' ' + (y + h - top) +
        ' L ' + (x + w) + ' ' + (y + top) + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>';
      const lid =
        '<ellipse cx="' + (x + w / 2) + '" cy="' + (y + top) + '" rx="' + (w / 2) +
        '" ry="' + top + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>';
      return body + lid;
    }
    case "document": {
      const rect =
        '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
        '" fill="' + safeFill(shape.fill, "none") + '" stroke="' + color +
        '" stroke-width="' + width + '"/>';
      const corner =
        '<polyline points="' + (x + w * 0.7) + ',' + y + ' ' + (x + w * 0.7) + ',' +
        (y + h * 0.3) + ' ' + (x + w) + ',' + (y + h * 0.3) + '" fill="none" stroke="' +
        color + '" stroke-width="' + width + '"/>';
      const lines =
        '<line x1="' + (x + w * 0.15) + '" y1="' + (y + h * 0.55) + '" x2="' +
        (x + w * 0.85) + '" y2="' + (y + h * 0.55) + '" stroke="' + color +
        '" stroke-width="' + Math.max(1, width * 0.6) + '" opacity="0.55"/>' +
        '<line x1="' + (x + w * 0.15) + '" y1="' + (y + h * 0.72) + '" x2="' +
        (x + w * 0.85) + '" y2="' + (y + h * 0.72) + '" stroke="' + color +
        '" stroke-width="' + Math.max(1, width * 0.6) + '" opacity="0.55"/>';
      return rect + corner + lines;
    }
    case "chevron": {
      const pts = [
        x + "," + y,
        (x + w - h / 2) + "," + y,
        (x + w) + "," + (y + h / 2),
        (x + w - h / 2) + "," + (y + h),
        x + "," + (y + h),
        (x + h / 2) + "," + (y + h / 2),
      ].join(" ");
      return (
        '<polygon points="' + pts + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>'
      );
    }
    case "rect":
    default:
      return (
        '<rect x="' + x + '" y="' + y + '" width="' + w +
        '" height="' + h + '" fill="' + safeFill(shape.fill, "none") +
        '" stroke="' + color + '" stroke-width="' + width + '"/>'
      );
  }
}

function imageElement(im) {
  const x = num(im.x, 0);
  const y = num(im.y, 0);
  const w = Math.max(1, num(im.w, 100));
  const h = Math.max(1, num(im.h, 80));
  const href = escapeXml(im.src || "");
  return (
    '<image x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
    '" href="' + href + '" preserveAspectRatio="xMidYMid meet"/>'
  );
}

function noteElement(note) {
  const color = safeColor(note.color, "#ffd166");
  const x = num(note.x, 0);
  const y = num(note.y, 0);
  const label = escapeXml(note.author || "comment");
  return (
    '<g>' +
    '<circle cx="' + x + '" cy="' + y + '" r="9" fill="' + color + '" stroke="#0c0c12" stroke-width="1.5"/>' +
    '<text x="' + x + '" y="' + (y + 4) + '" fill="#0c0c12" font-size="10" font-weight="700" ' +
    'text-anchor="middle" font-family="' + DEFAULT_FONT + '">!</text>' +
    '<title>' + label + "</title>" +
    "</g>"
  );
}

function textElement(el) {
  const color = safeColor(el.color, DEFAULT_STROKE_COLOR);
  const size = num(el.size, 16);
  const x = num(el.x, 0);
  const y = num(el.y, 0);
  return String(el.text || "")
    .split("\n")
    .map(
      (line, i) =>
        '<text x="' + x + '" y="' + (y + (i + 1) * (size + 2)) +
        '" fill="' + color + '" font-size="' + size +
        '" font-family="' + DEFAULT_FONT + '">' + escapeXml(line) + "</text>"
    )
    .join("");
}

function frameElement(fr) {
  const color = safeColor(fr.color, "#7b8cff");
  const x = num(fr.x, 0);
  const y = num(fr.y, 0);
  const w = num(fr.w, 0);
  const h = num(fr.h, 0);
  const label = escapeXml(fr.label || "Section");
  return (
    '<rect x="' + x + '" y="' + y + '" width="' + Math.max(0, w) +
    '" height="' + Math.max(0, h) + '" fill="' + safeFill(fr.fill, "none") +
    '" stroke="' + color + '" stroke-width="2"/>' +
    '<text x="' + (x + 6) + '" y="' + (y + 12) + '" fill="' + color +
    '" font-size="12" font-family="' + DEFAULT_FONT + '">' + label + "</text>"
  );
}

function connectorElement(c) {
  // Endpoints may be fixed coordinates or references to shapes; when a shape
  // reference cannot be resolved (shape missing), fall back to a fixed point.
  const from = endpoint(c.from);
  const to = endpoint(c.to);
  if (!from || !to) return "";
  const color = safeColor(c.color, "#36c5ff");
  const width = num(c.width, 2);
  const mx = (from.x + to.x) / 2;
  const path =
    "M " + from.x + " " + from.y + " C " + mx + " " + from.y + ", " +
    mx + " " + to.y + ", " + to.x + " " + to.y;
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = Math.max(6, width * 3);
  const tip =
    (to.x - head * Math.cos(angle - Math.PI / 6)) + "," +
    (to.y - head * Math.sin(angle - Math.PI / 6)) + " " +
    (to.x - head * Math.cos(angle + Math.PI / 6)) + "," +
    (to.y - head * Math.sin(angle + Math.PI / 6));
  return (
    '<path d="' + path + '" fill="none" stroke="' + color +
    '" stroke-width="' + width + '"/>' +
    '<polygon points="' + to.x + "," + to.y + " " + tip +
    '" fill="' + color + '" stroke="' + color + '"/>'
  );
}

// Resolve a connector endpoint (fixed point or shape reference, with the shape
// looked up from the provided shape list).
function endpoint(end) {
  if (!end) return null;
  if (end.fixed) return { x: num(end.fixed.x, 0), y: num(end.fixed.y, 0) };
  if (end.shapeId && endpointShape) {
    const shape = endpointShape(end.shapeId);
    if (shape) {
      const b = {
        x: num(shape.x, 0),
        y: num(shape.y, 0),
        w: num(shape.w, 0),
        h: num(shape.h, 0),
      };
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const anchor = end.anchor;
      if (anchor === "left") return { x: b.x, y: cy };
      if (anchor === "right") return { x: b.x + b.w, y: cy };
      if (anchor === "top") return { x: cx, y: b.y };
      if (anchor === "bottom") return { x: cx, y: b.y + b.h };
      return { x: cx, y: cy };
    }
  }
  return null;
}

// Set by buildBoardSvg so connector endpoints can resolve shape references.
let endpointShape = null;

/**
 * Build an SVG document string for a whiteboard's vector model.
 *
 * @param {object} opts
 * @param {number} opts.width - logical (CSS) width of the board.
 * @param {number} opts.height - logical (CSS) height of the board.
 * @param {Array}  [opts.strokes] - freehand strokes ({ points, color, width }).
 * @param {Array}  [opts.shapes] - shapes ({ type, x, y, w, h, color, fill, width }).
 * @param {Array}  [opts.textElements] - text elements ({ x, y, text, color, size }).
 * @param {Array}  [opts.images] - embedded images ({ x, y, w, h, src }).
 * @param {Array}  [opts.notes] - board comments ({ x, y, color, author }).
 * @returns {string} the serialized SVG document.
 */
export function buildBoardSvg({
  width,
  height,
  strokes = [],
  shapes = [],
  textElements = [],
  connectors = [],
  frames = [],
  images = [],
  notes = [],
}) {
  const w = Math.max(1, Math.round(num(width, 800)));
  const h = Math.max(1, Math.round(num(height, 600)));
  const shapeList = shapes || [];
  endpointShape = (id) => shapeList.find((s) => s.id === id) || null;
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h +
      '" width="' + w + '" height="' + h + '">',
    '<rect width="100%" height="100%" fill="' + DEFAULT_BACKGROUND + '"/>',
  ];
  (frames || []).forEach((f) => parts.push(frameElement(f)));
  (strokes || []).forEach((s) => {
    const el = strokePolyline(s);
    if (el) parts.push(el);
  });
  shapeList.forEach((s) => parts.push(shapeElement(s)));
  (images || []).forEach((im) => parts.push(imageElement(im)));
  (textElements || []).forEach((t) => parts.push(textElement(t)));
  (connectors || []).forEach((c) => {
    const el = connectorElement(c);
    if (el) parts.push(el);
  });
  (notes || []).forEach((n) => parts.push(noteElement(n)));
  endpointShape = null;
  parts.push("</svg>");
  return parts.join("");
}

export { escapeXml, safeColor, safeFill };
