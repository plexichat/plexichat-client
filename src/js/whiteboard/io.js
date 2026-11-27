// Extracted verbatim from whiteboard.js (lines 458-564)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { buildBoardSvg } from "../whiteboard/svg.js";
import { safeDownloadFilename } from "../suite/shared/download-filename.js";
import { openSafePrintWindow } from "../ui/safe-popup.js";

export function createBoardIo(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const state = ctx.state;
  function escapeHtmlText(...a) { return ctx.escapeHtmlText(...a); }
  function sanitizeBoard(...a) { return ctx.sanitizeBoard(...a); }
  function applyImportedBoard(...a) { return ctx.applyImportedBoard(...a); }
  function resizeCanvasToDisplay(...a) { return ctx.resizeCanvasToDisplay(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }

  // ---- Export / Import ----------------------------------------------------

  function exportWhiteboardPNG() {
    if (!state.canvas) return;
    var dataURL = state.canvas.toDataURL("image/png");
    var a = document.createElement("a");
    a.href = dataURL;
    var title = state.artifact && state.artifact.title ? state.artifact.title.replace(/\s+/g, "-") : "whiteboard";
    // A shared artifact's title is app data, not a local path. Reduce it to a
    // single bounded basename before it becomes the suggested download name,
    // otherwise "../../x", NUL/control characters or an over-long title leak
    // into the save dialog (the same sink PlexiSuite already guards).
    a.download = safeDownloadFilename(title, "whiteboard") + ".png";
    a.click();
  }

  function exportWhiteboardJPEG() {
    if (!state.canvas) return;
    var dataURL = state.canvas.toDataURL("image/jpeg", 0.92);
    var a = document.createElement("a");
    a.href = dataURL;
    var title = state.artifact && state.artifact.title ? state.artifact.title.replace(/\s+/g, "-") : "whiteboard";
    a.download = safeDownloadFilename(title, "whiteboard") + ".jpg";
    a.click();
  }

  function exportWhiteboardPDF() {
    if (!state.canvas) return;
    var dataURL = state.canvas.toDataURL("image/png");
    // toDataURL always returns a base64 image, but the value is interpolated
    // into an <img src> in a popup document. Refuse anything else so a future
    // tainted-canvas fallback cannot smuggle markup into that attribute.
    if (typeof dataURL !== "string" || dataURL.indexOf("data:image/") !== 0) return;
    var img = new Image();
    img.onload = function () {
      var win = openSafePrintWindow();
      if (!win) return;
      var title = state.artifact && state.artifact.title ? state.artifact.title : "Whiteboard";
      win.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + escapeHtmlText(title) + "</title>");
      win.document.write("<style>@page{margin:1cm}body{margin:0;display:flex;justify-content:center;align-items:center;height:100vh;background:#fff}img{max-width:100%;max-height:100vh;object-fit:contain}</style>");
      // The snapshot <img> is the entire content of the printed page, not a
      // decorative flourish, so it needs an accessible name. escapeHtmlText
      // is the canonical five-character escaper and is safe in the
      // single-quoted alt attribute (a clobbered bridge cannot inject markup).
      win.document.write("</head><body><main><img src='" + dataURL + "' alt='" + escapeHtmlText(title) + "'></main></body></html>");
      win.document.close();
      win.print();
    };
    img.src = dataURL;
  }

  function exportWhiteboardSVG() {
    if (!state.canvas) return;
    // Serialize the vector board to an editable SVG via the pure, unit-tested
    // helper in whiteboard/svg.js (coordinates coerced, colors allow-listed,
    // text XML-escaped).
    const dpr = window.devicePixelRatio || 1;
    const svg = buildBoardSvg({
      width: state.canvas.width / dpr,
      height: state.canvas.height / dpr,
      strokes: state.strokes,
      shapes: state.shapes,
      textElements: state.textElements,
      connectors: state.connectors,
      frames: state.frames,
      images: state.images,
      notes: state.notes,
    });
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const title =
      state.artifact && state.artifact.title
        ? state.artifact.title.replace(/\s+/g, "-")
        : "whiteboard";
    a.download = safeDownloadFilename(title, "whiteboard") + ".svg";
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function loadPlexiboardFile(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      if (typeof window.showToast === "function") {
        window.showToast("File too large (max 10MB).", "error");
      }
      return;
    }
    if (!file.name.endsWith(".plexiboard")) {
      if (typeof window.showToast === "function") {
        window.showToast("Invalid file type. Only .plexiboard files are supported.", "error");
      }
      return;
    }
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var parsed = JSON.parse(e.target.result);
        var board = sanitizeBoard(parsed);
        if (!board) throw new Error("Invalid board data");
        applyImportedBoard(board);
        if (board.canvas && board.canvas.width && board.canvas.height) {
          resizeCanvasToDisplay();
        }
        state.dirty = true;
        void persistSnapshot();
        if (typeof window.showToast === "function") {
          window.showToast("Whiteboard imported successfully.", "success");
        }
      } catch (err) {
        if (typeof window.showToast === "function") {
          window.showToast("Failed to import: " + err.message, "error");
        }
      }
    };
    reader.readAsText(file);
  }


  return {
    exportWhiteboardPNG,
    exportWhiteboardJPEG,
    exportWhiteboardPDF,
    exportWhiteboardSVG,
    loadPlexiboardFile,
  };
}
