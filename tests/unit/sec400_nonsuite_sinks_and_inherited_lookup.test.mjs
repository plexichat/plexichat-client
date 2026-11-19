/**
 * SEC400 follow-up: two non-suite sinks that the suite-only invariant test
 * (sec400_download_filename_sinks.test.mjs) deliberately leaves uncovered.
 *
 * 1. Whiteboard exports (src/js/whiteboard/io.js) name the downloaded PNG/JPEG/
 *    SVG from `state.artifact.title`, which is app data on a shared artifact —
 *    not a path the local user chose. Before the fix it reached `a.download`
 *    verbatim, so `../../x`, NUL/control characters, quotes and over-long names
 *    leaked into the save dialog. PlexiSuite already reduces such values with
 *    `safeDownloadFilename`; these sinks must do the same.
 *
 * 2. The audit-log renderer (src/js/features/reports.js) looked up its icon in
 *    a plain `{}` with `actionIcons[entry.action_type]`. A bare lookup also sees
 *    inherited properties: an action named `__proto__`/`constructor`/`toString`
 *    resolves to Object.prototype or a builtin function, and if anything has
 *    polluted `Object.prototype` with a markup-valued key, an unknown action of
 *    that name splices attacker HTML straight into the list's innerHTML. The
 *    lookup must be own-key only with an inert fallback.
 *
 * Both checks use acorn (comments/strings mentioning a sink are invisible) and
 * the behavioural tests exercise the real exported functions under happy-dom.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};
const HELPER = "safeDownloadFilename";

function allNodes(ast) {
  const out = [], stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    out.push(n);
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) stack.push(...v);
      else if (v && typeof v === "object") stack.push(v);
    }
  }
  return out;
}
function dotted(n) {
  if (!n) return "";
  if (n.type === "Identifier") return n.name;
  if (n.type === "MemberExpression" && !n.computed && n.property.type === "Identifier") {
    const b = dotted(n.object);
    return b ? `${b}.${n.property.name}` : n.property.name;
  }
  return "";
}
function isDownloadTarget(n) {
  if (!n || n.type !== "MemberExpression" || !n.property) return false;
  if (n.computed) {
    return n.property.type === "Literal" && n.property.value === "download";
  }
  return n.property.type === "Identifier" && n.property.name === "download";
}
function usesHelper(expr) {
  return allNodes(expr).some((n) => n.type === "CallExpression" && dotted(n.callee) === HELPER);
}
function findDownloadAssignments(source) {
  const ast = parse(source, OPTS);
  return allNodes(ast)
    .filter((n) => n.type === "AssignmentExpression" && isDownloadTarget(n.left))
    .map((n) => ({ line: n.loc.start.line, safe: usesHelper(n.right) }));
}
function importsHelper(source) {
  const ast = parse(source, OPTS);
  return allNodes(ast).some((n) => n.type === "ImportDeclaration"
    && /download-filename\.js$/.test(String(n.source.value || ""))
    && n.specifiers.some((s) => s.type === "ImportSpecifier" && s.imported.name === HELPER));
}

const ioSource = readFileSync(
  resolve(CLIENT, "src/js/whiteboard/io.js"), "utf8",
);
const reportsSource = readFileSync(
  resolve(CLIENT, "src/js/features/reports.js"), "utf8",
);

test("whiteboard export download sinks are statically guarded", () => {
  const sinks = findDownloadAssignments(ioSource);
  assert.equal(sinks.length, 3, `expected 3 whiteboard download sinks, saw ${sinks.length}`);
  assert.equal(importsHelper(ioSource), true, "io.js must import safeDownloadFilename");
  for (const sink of sinks) {
    assert.equal(sink.safe, true, `unsanitized whiteboard download sink at line ${sink.line}`);
  }
});

test("detector self-tests: raw sinks flagged, helper-wrapped sinks accepted", () => {
  const raw = findDownloadAssignments([
    "a.download = title + '.png';",
    "a['download'] = '../../etc/passwd';",
    "",
  ].join("\n"));
  assert.deepEqual(raw.map((v) => v.safe), [false, false]);
  const wrapped = findDownloadAssignments(
    "a.download = safeDownloadFilename(title, 'whiteboard') + '.png';",
  );
  assert.deepEqual(wrapped.map((v) => v.safe), [true]);
  // A mention in a comment/string is not an AssignmentExpression node.
  assert.deepEqual(findDownloadAssignments("// a.download = evil;\nconst s = 'a.download = x';"), []);
});

test("audit icon lookup is own-key only", () => {
  // Comments aside, the raw inherited lookup must be gone from the renderer.
  assert.ok(
    !/\$\{actionIcons\s*\[/.test(reportsSource),
    "bare actionIcons[...] interpolation must not remain",
  );
  assert.match(
    reportsSource,
    /hasOwnProperty\.call\(\s*actionIcons\s*,/,
    "audit icon lookup must be restricted to own keys",
  );
});

// ---- behavioural tests ----------------------------------------------------

const window = new Window({ url: "https://plexichat.example" });
globalThis.window = window;
globalThis.document = window.document;

const { safeDownloadFilename } = await import(
  "../../src/js/suite/shared/download-filename.js"
);
const { createBoardIo } = await import("../../src/js/whiteboard/io.js");

const HOSTILE_TITLE = "../../evil\u0000/board\u0001<svg onload=alert(1)>";

function captureAnchors(fn) {
  const created = [];
  const original = document.createElement.bind(document);
  const originalClick = window.HTMLAnchorElement.prototype.click;
  window.HTMLAnchorElement.prototype.click = function () {};
  document.createElement = function (tag, ...rest) {
    const el = original(tag, ...rest);
    if (String(tag).toLowerCase() === "a") created.push(el);
    return el;
  };
  try {
    fn();
  } finally {
    document.createElement = original;
    window.HTMLAnchorElement.prototype.click = originalClick;
  }
  return created;
}

function makeIo(title) {
  return createBoardIo({
    state: {
      canvas: {
        width: 200,
        height: 100,
        toDataURL: () => "data:image/png;base64,AAAA",
      },
      artifact: { title },
      strokes: [], shapes: [], textElements: [], connectors: [],
      frames: [], images: [], notes: [],
    },
    escapeHtmlText: (v) => String(v),
    sanitizeBoard: (v) => v,
    applyImportedBoard: () => {},
    resizeCanvasToDisplay: () => {},
    persistSnapshot: () => {},
  });
}

test("whiteboard PNG/JPEG/SVG export filenames are reduced to one safe basename", async () => {
  // The exporter first collapses whitespace to '-', then must bound the name.
  const safeTitle = safeDownloadFilename(HOSTILE_TITLE.replace(/\s+/g, "-"));
  assert.ok(safeTitle.startsWith("board"), "basename step should keep the file name");
  assert.ok(!safeTitle.includes("../"), "no traversal segments may survive");
  assert.ok(!safeTitle.includes("\u0000"), "control characters must be stripped");

  for (const [method, ext] of [
    ["exportWhiteboardPNG", ".png"],
    ["exportWhiteboardJPEG", ".jpg"],
  ]) {
    const anchors = captureAnchors(() => makeIo(HOSTILE_TITLE)[method]());
    assert.equal(anchors.length, 1, `${method} should mint one download anchor`);
    assert.equal(anchors[0].download, safeTitle + ext);
    assert.ok(!anchors[0].download.includes("../"), "no traversal segments may survive");
  }

  // SVG goes through buildBoardSvg + createObjectURL; stub the object URL mint.
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const originalDpr = window.devicePixelRatio;
  URL.createObjectURL = () => "blob:https://plexichat.example/board";
  URL.revokeObjectURL = () => {};
  window.devicePixelRatio = 1;
  try {
    const anchors = captureAnchors(() => makeIo(HOSTILE_TITLE).exportWhiteboardSVG());
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0].download, safeTitle + ".svg");
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    window.devicePixelRatio = originalDpr;
  }
});

test("audit action icon ignores inherited/polluted keys and renders inert text", async () => {
  const { _renderAuditLogEntries } = await import("../../src/js/features/reports.js");
  const PWN = '<img src=x onerror="window.__pwned=1">';
  Object.prototype.pwnIcon = PWN;
  try {
    // A polluted own-key-shaped action must not resolve through the prototype.
    let container = document.createElement("div");
    _renderAuditLogEntries(container, [{ action_type: "pwnIcon", created_at: 1 }]);
    let html = String(container.innerHTML);
    assert.ok(!html.includes("<img"), "polluted icon value must not become markup");
    assert.equal(window.__pwned, undefined, "no injected handler may run");
    assert.ok(html.includes("ph-clipboard"), "default icon must be used instead");

    // Well-known inherited keys must not leak builtin source / [object Object].
    for (const key of ["__proto__", "constructor", "toString", "valueOf"]) {
      container = document.createElement("div");
      _renderAuditLogEntries(container, [{ action_type: key, created_at: 1 }]);
      html = String(container.innerHTML);
      assert.ok(html.includes("ph-clipboard"), `${key} should fall back to default icon`);
      assert.ok(!html.includes("[object Object]"), `${key} leaked Object.prototype`);
      assert.ok(!html.includes("native code"), `${key} leaked a builtin function`);
    }

    // A genuine known action keeps its own icon.
    container = document.createElement("div");
    _renderAuditLogEntries(container, [{ action_type: "server_create", created_at: 1 }]);
    assert.ok(String(container.innerHTML).includes("ph-buildings"));
  } finally {
    delete Object.prototype.pwnIcon;
  }
});
