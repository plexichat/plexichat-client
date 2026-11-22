// Extracted verbatim from whiteboard.js (lines 2636-2725)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

// Imported boards cap embedded images at 50 (see sanitizeBoard() in
// whiteboard.js). A live `image` op must obey the same ceiling: otherwise a
// single peer could push an unlimited number of ~0.6MB data URLs, exhausting
// memory on every viewer and bloating every persisted snapshot. The other
// remote collection handlers already apply their import-parity caps; images
// were the one collection left unbounded.
export const MAX_REMOTE_IMAGES = 50;

export function createImagesUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const state = ctx.state;
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function renderSelection(...a) { return ctx.renderSelection(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastOp(...a) { return ctx.broadcastOp(...a); }
  function nextTemplateId(...a) { return ctx.nextTemplateId(...a); }

  // ---- Image embedding --------------------------------------------------

  const MAX_IMAGE_DATA_URL = 650000;

  // Locally embedded images are always downscaled to a PNG data URL (see
  // insertImageFromFile), and the same policy is enforced for imported boards
  // by sanitizeBoard(). A live `image` op from a collaborator must obey it too:
  // otherwise a peer could push `http://attacker/track.png` and make every
  // viewer's browser fetch it (privacy leak / tracking beacon), or smuggle a
  // `data:image/svg+xml` or `javascript:` URL into an <img> sink. The whitelist
  // below only accepts bounded raster data URLs.
  const REMOTE_IMAGE_SRC_RE =
    /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/;

  function sanitizeRemoteImage(image) {
    if (!image || typeof image !== "object") return null;
    var src = typeof image.src === "string" ? image.src : "";
    if (src.length > MAX_IMAGE_DATA_URL || !REMOTE_IMAGE_SRC_RE.test(src)) {
      return null;
    }
    var id = (typeof image.id === "string" || typeof image.id === "number")
      ? String(image.id) : "";
    if (!id || id.length > 128) return null;
    function finite(value, fallback) {
      var n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    }
    return {
      id: id,
      x: finite(image.x, 0),
      y: finite(image.y, 0),
      w: Math.min(1024, Math.max(1, finite(image.w, 100))),
      h: Math.min(1024, Math.max(1, finite(image.h, 80))),
      src: src,
    };
  }

  function insertImageFromFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      if (typeof window.showToast === "function") {
        window.showToast("Please choose an image file.", "error");
      }
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      if (typeof window.showToast === "function") {
        window.showToast("Image too large (max 3MB).", "error");
      }
      return;
    }
    var reader = new FileReader();
    reader.onload = function (e) {
      var src = String(e.target.result || "");
      // Downscale to a bounded canvas so the payload stays within the artifact
      // size cap (image embedding is not free: the full data URL is persisted).
      var img = new Image();
      img.onload = function () {
        var MAX_DIM = 1024;
        var scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        var ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, c.width, c.height);
        var out = c.toDataURL("image/png");
        if (out.length > MAX_IMAGE_DATA_URL) {
          if (typeof window.showToast === "function") {
            window.showToast("Image too large to embed (max ~0.6MB data).", "error");
          }
          return;
        }
        insertImageAtCenter(out, c.width, c.height);
      };
      img.onerror = function () {
        if (typeof window.showToast === "function") {
          window.showToast("Could not read that image.", "error");
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  }

  function insertImageAtCenter(src, w, h) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") {
        window.showToast("This whiteboard is read-only.", "info");
      }
      return;
    }
    var canvas = state.canvas;
    var width = canvas ? (canvas.width / (window.devicePixelRatio || 1)) : 800;
    var height = canvas ? (canvas.height / (window.devicePixelRatio || 1)) : 600;
    var dispW = Math.min(320, Math.max(48, w || 100));
    var dispH = Math.min(240, Math.max(48, h || 80));
    var im = {
      id: nextTemplateId("im"),
      x: Math.max(0, width / 2 - dispW / 2),
      y: Math.max(0, height / 2 - dispH / 2),
      w: dispW,
      h: dispH,
      src: src,
    };
    state.images.push(im);
    state.selection = { kind: "image", id: im.id };
    state.multiSelection = [];
    state.dirty = true;
    replayStrokes();
    renderSelection();
    void persistSnapshot();
    broadcastOp("image", { image: im, actor_id: currentUserId() });
  }

  function applyRemoteImage(op) {
    var clean = sanitizeRemoteImage(op && op.image);
    if (!clean) return;
    var existing = state.images.find(function (x) { return x.id === clean.id; });
    if (existing) Object.assign(existing, clean);
    else if (state.images.length < MAX_REMOTE_IMAGES) state.images.push(clean);
    replayStrokes();
  }

  // ---- Minimap ----------------------------------------------------------

  return {
    MAX_IMAGE_DATA_URL,
    insertImageFromFile,
    insertImageAtCenter,
    applyRemoteImage,
  };
}
