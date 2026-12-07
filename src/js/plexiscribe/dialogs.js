import { inertDialogSiblings } from "../ui/dialog-inert.js";

var FIND_MATCHES = [];
var FIND_CURRENT_INDEX = -1;
var DIALOG_OVERLAY = null;
// The control that had focus before a dialog opened. Hiding the overlay with a
// focused input inside it leaves focus on <body>, so closeDialog() puts focus
// back here. A pending deferred focus is tracked too: several show* helpers
// focus an input via a timer, and that timer must not fire after the dialog was
// closed (otherwise it steals focus back to a now-hidden node).
var DIALOG_OPENER = null;
var DIALOG_FOCUS_TIMER = null;
var DIALOG_RESTORE_INERT = null;

function rememberOpener() {
    var active = typeof document.activeElement !== "undefined" ? document.activeElement : null;
    if (!active || active === document.body || active === document.documentElement ||
        typeof active.focus !== "function") {
        DIALOG_OPENER = null;
        return;
    }
    DIALOG_OPENER = active;
}

function deferDialogFocus(el, delay) {
    if (DIALOG_FOCUS_TIMER !== null) clearTimeout(DIALOG_FOCUS_TIMER);
    DIALOG_FOCUS_TIMER = setTimeout(function () {
        DIALOG_FOCUS_TIMER = null;
        // Only focus while the dialog is still open and the target is live.
        if (DIALOG_OVERLAY && !DIALOG_OVERLAY.classList.contains("hidden") &&
            el && document.contains(el)) {
            el.focus();
        }
    }, delay || 0);
}

import { replaceSelectionText, replaceSelectionHtml, wrapSelectionInLink } from './format.js';
// Static escaper, never the mutable `window.escapeHtml` bridge: a clobbered
// bridge (page script / DOM clobbering) would turn the image caption below into
// live markup when the fragment is parsed into the editor.
import { escapeHtml } from '../ui/sanitize.js';

function openDialogOverlay(overlay) {
    overlay.classList.remove('hidden');
    if (DIALOG_RESTORE_INERT) DIALOG_RESTORE_INERT();
    DIALOG_RESTORE_INERT = inertDialogSiblings(overlay);
}

function createOverlay() {
    var existing = document.getElementById("plexiscribe-dialog-overlay");
    if (existing) return existing;

    var overlay = document.createElement("div");
    overlay.id = "plexiscribe-dialog-overlay";
    overlay.className = "plexiscribe-dialog-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "plexiscribe-dialog-title");
    overlay.innerHTML = '<div class="plexiscribe-dialog-modal" id="plexiscribe-dialog-content"></div>';
    document.body.appendChild(overlay);

    overlay.addEventListener("click", function (e) {
        if (e.target === overlay) {
            closeDialog();
        }
    });

    DIALOG_OVERLAY = overlay;
    return overlay;
}

function closeDialog() {
    // Cancel any deferred input focus before hiding, so it cannot re-focus a
    // node inside the now-hidden overlay after we restore focus to the opener.
    if (DIALOG_FOCUS_TIMER !== null) {
        clearTimeout(DIALOG_FOCUS_TIMER);
        DIALOG_FOCUS_TIMER = null;
    }
    if (DIALOG_OVERLAY) {
        DIALOG_OVERLAY.classList.add("hidden");
    }
    if (DIALOG_RESTORE_INERT) {
        DIALOG_RESTORE_INERT();
        DIALOG_RESTORE_INERT = null;
    }
    var opener = DIALOG_OPENER;
    DIALOG_OPENER = null;
    if (opener && document.contains(opener) && typeof opener.focus === "function") {
        opener.focus();
    }
}

export function showFindReplace(editor, _onFind, _onReplace) {
    var overlay = createOverlay();
    var modal = document.getElementById("plexiscribe-dialog-content");
    if (!modal) return;

    FIND_MATCHES = [];
    FIND_CURRENT_INDEX = -1;

    modal.innerHTML =
        '<div class="plexiscribe-find-replace-dialog">' +
        '<h3 id="plexiscribe-dialog-title">Find &amp; Replace</h3>' +
        '<div class="find-replace-row">' +
        '<label for="plexiscribe-find-input">Find:</label>' +
        '<input type="text" id="plexiscribe-find-input" class="plexiscribe-dialog-input" />' +
        '</div>' +
        '<div class="find-replace-row">' +
        '<label for="plexiscribe-replace-input">Replace:</label>' +
        '<input type="text" id="plexiscribe-replace-input" class="plexiscribe-dialog-input" />' +
        '</div>' +
        '<div class="find-replace-actions">' +
        '<button id="plexiscribe-find-prev" class="ribbon-btn">Previous</button>' +
        '<button id="plexiscribe-find-next" class="ribbon-btn">Next</button>' +
        '<span id="plexiscribe-find-count" class="ribbon-btn" role="status" aria-live="polite" aria-atomic="true">0 matches</span>' +
        '</div>' +
        '<div class="find-replace-actions">' +
        '<button id="plexiscribe-replace" class="ribbon-btn">Replace</button>' +
        '<button id="plexiscribe-replace-all" class="ribbon-btn">Replace All</button>' +
        '<button id="plexiscribe-dialog-close" class="ribbon-btn">Close</button>' +
        '</div>' +
        '</div>';

    rememberOpener();
    openDialogOverlay(overlay);

    var findInput = document.getElementById("plexiscribe-find-input");
    var replaceInput = document.getElementById("plexiscribe-replace-input");
    var findPrevBtn = document.getElementById("plexiscribe-find-prev");
    var findNextBtn = document.getElementById("plexiscribe-find-next");
    var findCountEl = document.getElementById("plexiscribe-find-count");
    var replaceBtn = document.getElementById("plexiscribe-replace");
    var replaceAllBtn = document.getElementById("plexiscribe-replace-all");
    var closeBtn = document.getElementById("plexiscribe-dialog-close");

    if (!findInput) return;

    deferDialogFocus(findInput, 50);

    // updateFindMatches() walks the document; coalesce keystrokes.
    var findTimer = null;
    findInput.addEventListener("input", function () {
        if (findTimer) clearTimeout(findTimer);
        findTimer = setTimeout(function () {
            findTimer = null;
            updateFindMatches(findInput.value);
            if (findCountEl) findCountEl.textContent = String(FIND_MATCHES.length) + " matches";
        }, 80);
    });

    if (findPrevBtn) {
        findPrevBtn.addEventListener("click", function () {
            navigateFindMatch(-1);
        });
    }
    if (findNextBtn) {
        findNextBtn.addEventListener("click", function () {
            navigateFindMatch(1);
        });
    }
    if (replaceBtn && replaceInput) {
        replaceBtn.addEventListener("click", function () {
            var query = findInput.value;
            var replace = replaceInput.value;
            if (query && FIND_CURRENT_INDEX >= 0 && FIND_CURRENT_INDEX < FIND_MATCHES.length) {
                applyReplace(query, replace, editor);
                updateFindMatches(query);
                if (findCountEl) findCountEl.textContent = String(FIND_MATCHES.length) + " matches";
            } else {
                navigateFindMatch(1);
            }
        });
    }
    if (replaceAllBtn && replaceInput) {
        replaceAllBtn.addEventListener("click", function () {
            var query = findInput.value;
            var replace = replaceInput.value;
            if (query) {
                replaceAllMatches(query, replace, editor);
                clearFindMatches();
                if (findCountEl) findCountEl.textContent = "0 matches";
            }
        });
    }
    if (closeBtn) {
        closeBtn.addEventListener("click", closeDialog);
    }
}

function updateFindMatches(query) {
    FIND_MATCHES = [];
    FIND_CURRENT_INDEX = -1;
    var editorEl = findEditorElement();
    if (!query || !editorEl) return;

    var walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT, null, false);
    var node;
    while ((node = walker.nextNode()) !== null) {
        var text = node.textContent;
        var idx = 0;
        var lowerText = text.toLowerCase();
        var lowerQuery = query.toLowerCase();
        while ((idx = lowerText.indexOf(lowerQuery, idx)) !== -1) {
            FIND_MATCHES.push({ node: node, start: idx, end: idx + query.length });
            idx += query.length;
        }
    }

    if (FIND_MATCHES.length > 0) {
        FIND_CURRENT_INDEX = 0;
        highlightFindMatch(0);
    }
}

function clearFindMatches() {
    FIND_MATCHES = [];
    FIND_CURRENT_INDEX = -1;
    clearFindHighlights();
}

// The dialog is opened for whichever editor is mounted; ask the DOM rather than
// closing over one editor, because replace-all can run after a re-mount.
function findEditorElement() {
    return document.querySelector(".plexiscribe-editor");
}

function navigateFindMatch(dir) {
    if (FIND_MATCHES.length === 0) return;
    FIND_CURRENT_INDEX = FIND_CURRENT_INDEX + dir;
    if (FIND_CURRENT_INDEX < 0) FIND_CURRENT_INDEX = FIND_MATCHES.length - 1;
    if (FIND_CURRENT_INDEX >= FIND_MATCHES.length) FIND_CURRENT_INDEX = 0;
    highlightFindMatch(FIND_CURRENT_INDEX);
}

function highlightFindMatch(index) {
    clearFindHighlights();
    if (index < 0 || index >= FIND_MATCHES.length) return;
    var match = FIND_MATCHES[index];
    if (!match || !match.node) return;
    // Simple approach: select the range
    try {
        var sel = window.getSelection();
        var range = document.createRange();
        range.setStart(match.node, match.start);
        range.setEnd(match.node, match.end);
        sel.removeAllRanges();
        sel.addRange(range);
    } catch {}
}

function clearFindHighlights() {
    // TreeWalker-based highlighting would require marking nodes; simplified approach
}

function applyReplace(query, replace, _editor) {
    var sel = window.getSelection();
    if (sel.rangeCount && sel.toString().toLowerCase() === query.toLowerCase()) {
        replaceSelectionText(replace);
    }
}

function replaceAllMatches(query, replace, editor) {
    if (!editor || !editor.element || !query) return 0;
    var el = editor.element;
    var needle = String(query);
    if (!needle) return 0;
    var lowerNeedle = needle.toLowerCase();
    var replacement = String(replace == null ? "" : replace);

    // Replace inside text nodes only. Reassigning el.innerHTML with the user's
    // "Replace with" string parses markup such as `<img src=x onerror=...>`
    // into live, scriptable nodes (stored/DOM XSS). Writing through
    // textContent keeps the replacement as inert text.
    var nodes = [];
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
    var node;
    while ((node = walker.nextNode()) !== null) {
        var parent = node.parentElement;
        if (parent && /^(SCRIPT|STYLE)$/i.test(parent.tagName)) continue;
        nodes.push(node);
    }
    var count = 0;
    nodes.forEach(function (n) {
        var text = n.textContent || "";
        var lower = text.toLowerCase();
        if (lower.indexOf(lowerNeedle) === -1) return;
        var out = "";
        var pos = 0;
        var idx;
        while ((idx = lower.indexOf(lowerNeedle, pos)) !== -1) {
            out += text.slice(pos, idx) + replacement;
            pos = idx + needle.length;
            count++;
        }
        out += text.slice(pos);
        n.textContent = out;
    });
    return count;
}

export function showInsertTable(editor, rows, cols) {
    rows = rows || 3;
    cols = cols || 3;
    var overlay = createOverlay();
    var modal = document.getElementById("plexiscribe-dialog-content");
    if (!modal) return;

    var maxRows = 20;
    var maxCols = 12;

    var gridHtml = "";
    for (var r = 0; r < maxRows; r++) {
        gridHtml += '<div class="table-grid-row" role="row">';
        for (var c = 0; c < maxCols; c++) {
            var selected = r < rows && c < cols;
            gridHtml += '<div class="table-grid-cell' + (selected ? " selected" : "") + '" role="gridcell" aria-selected="' + (selected ? "true" : "false") + '" aria-label="' + (c + 1) + ' columns by ' + (r + 1) + ' rows" data-row="' + r + '" data-col="' + c + '"></div>';
        }
        gridHtml += '</div>';
    }

    modal.innerHTML =
        '<div class="plexiscribe-insert-table-dialog">' +
        '<h3 id="plexiscribe-dialog-title">Insert Table</h3>' +
        '<div class="table-grid" role="grid" aria-multiselectable="true" aria-label="Table size: choose rows and columns">' + gridHtml + '</div>' +
        '<div class="find-replace-actions">' +
        '<button id="plexiscribe-table-insert" class="ribbon-btn">Insert ' + rows + '&times;' + cols + '</button>' +
        '<button id="plexiscribe-dialog-close" class="ribbon-btn">Cancel</button>' +
        '</div>' +
        '</div>';

    rememberOpener();
    openDialogOverlay(overlay);

    modal.querySelectorAll(".table-grid-cell").forEach(function (cell) {
        cell.addEventListener("click", function () {
            var r = parseInt(cell.dataset.row);
            var c = parseInt(cell.dataset.col);
            if (r < rows && c < cols) {
                rows = r + 1;
                cols = c + 1;
                modal.querySelectorAll(".table-grid-cell").forEach(function (cc) {
                    var isSelected = parseInt(cc.dataset.row) < rows && parseInt(cc.dataset.col) < cols;
                    cc.classList.toggle("selected", isSelected);
                    cc.setAttribute("aria-selected", isSelected ? "true" : "false");
                });
                modal.querySelector("#plexiscribe-table-insert").textContent = "Insert " + rows + "\u00d7" + cols;
            }
        });
    });

    var insertBtn = document.getElementById("plexiscribe-table-insert");
    if (insertBtn) {
        insertBtn.addEventListener("click", function () {
            var tableHtml = '<table aria-label="Inserted table"><thead><tr>';
            for (var cc = 0; cc < cols; cc++) {
                tableHtml += '<th scope="col">Header</th>';
            }
            tableHtml += '</tr></thead><tbody>';
            for (var rr = 1; rr < rows; rr++) {
                tableHtml += "<tr>";
                for (var cc2 = 0; cc2 < cols; cc2++) {
                    tableHtml += "<td>Cell</td>";
                }
                tableHtml += "</tr>";
            }
            tableHtml += "</tbody></table>";
            replaceSelectionHtml(tableHtml);
            closeDialog();
        });
    }

    var closeBtn = document.getElementById("plexiscribe-dialog-close");
    if (closeBtn) {
        closeBtn.addEventListener("click", closeDialog);
    }
}

export function showInsertImage(editor, url, caption) {
    url = url || "";
    caption = caption || "";
    var overlay = createOverlay();
    var modal = document.getElementById("plexiscribe-dialog-content");
    if (!modal) return;

    modal.innerHTML =
        '<div class="plexiscribe-insert-image-dialog">' +
        '<h3 id="plexiscribe-dialog-title">Insert Image</h3>' +
        '<div class="find-replace-row"><label for="plexiscribe-image-url">URL:</label>' +
        '<input type="text" id="plexiscribe-image-url" class="plexiscribe-dialog-input" value="' + escapeAttr(url) + '" /></div>' +
        '<div class="find-replace-row"><label for="plexiscribe-image-caption">Caption:</label>' +
        '<input type="text" id="plexiscribe-image-caption" class="plexiscribe-dialog-input" value="' + escapeAttr(caption) + '" /></div>' +
        '<div class="find-replace-actions">' +
        '<button id="plexiscribe-image-insert" class="ribbon-btn">Insert</button>' +
        '<button id="plexiscribe-dialog-close" class="ribbon-btn">Cancel</button>' +
        '</div>' +
        '</div>';

    rememberOpener();
    openDialogOverlay(overlay);

    var urlInput = document.getElementById("plexiscribe-image-url");
    var captionInput = document.getElementById("plexiscribe-image-caption");
    var insertBtn = document.getElementById("plexiscribe-image-insert");
    var closeBtn = document.getElementById("plexiscribe-dialog-close");

    if (urlInput) deferDialogFocus(urlInput, 50);

    if (insertBtn) {
        insertBtn.addEventListener("click", function () {
            var src = urlInput ? urlInput.value : "";
            if (src) {
                var captionText = captionInput ? captionInput.value : "";
                var altText = (captionText || "").trim() || "Document image";
                var html = '<figure><img src="' + escapeAttr(src) + '" alt="' + escapeAttr(altText) + '"/>';
                if (captionText) html += '<figcaption>' + escapeHtml(captionText) + '</figcaption>';
                html += '</figure>';
                replaceSelectionHtml(html);
            }
            closeDialog();
        });
    }
    if (closeBtn) {
        closeBtn.addEventListener("click", closeDialog);
    }
}

export function showInsertLink(editor, url, text) {
    url = url || "";
    text = text || "";
    var overlay = createOverlay();
    var modal = document.getElementById("plexiscribe-dialog-content");
    if (!modal) return;

    modal.innerHTML =
        '<div class="plexiscribe-insert-link-dialog">' +
        '<h3 id="plexiscribe-dialog-title">Insert Link</h3>' +
        '<div class="find-replace-row"><label for="plexiscribe-link-url">URL:</label>' +
        '<input type="text" id="plexiscribe-link-url" class="plexiscribe-dialog-input" value="' + escapeAttr(url) + '" /></div>' +
        '<div class="find-replace-row"><label for="plexiscribe-link-text">Text:</label>' +
        '<input type="text" id="plexiscribe-link-text" class="plexiscribe-dialog-input" value="' + escapeAttr(text) + '" /></div>' +
        '<div class="find-replace-actions">' +
        '<button id="plexiscribe-link-insert" class="ribbon-btn">Insert</button>' +
        '<button id="plexiscribe-dialog-close" class="ribbon-btn">Cancel</button>' +
        '</div>' +
        '</div>';

    rememberOpener();
    openDialogOverlay(overlay);

    var urlInput = document.getElementById("plexiscribe-link-url");
    var textInput = document.getElementById("plexiscribe-link-text");
    var insertBtn = document.getElementById("plexiscribe-link-insert");
    var closeBtn = document.getElementById("plexiscribe-dialog-close");

    if (urlInput) deferDialogFocus(urlInput, 50);

    if (insertBtn) {
        insertBtn.addEventListener("click", function () {
            var href = urlInput ? urlInput.value : "";
            var linkText = textInput ? textInput.value : href;
            if (href) {
                var trimmedHref = href.trim();
                if (!/^https?:\/\//i.test(trimmedHref) && !/^\//i.test(trimmedHref) && !/^mailto:/i.test(trimmedHref)) {
                    if (typeof window.showToast === "function") {
                        window.showToast("Invalid URL protocol. Only http, https, mailto, and relative paths are allowed.", "error");
                    }
                    closeDialog();
                    return;
                }
                wrapSelectionInLink(trimmedHref);
            }
            var sel = window.getSelection();
            if (sel.rangeCount) {
                var span = document.createElement("span");
                span.textContent = linkText;
                sel.getRangeAt(0).deleteContents();
                sel.getRangeAt(0).insertNode(span);
            }
            closeDialog();
        });
    }
    if (closeBtn) {
        closeBtn.addEventListener("click", closeDialog);
    }
}

export function showTableProperties(editor, tableId) {
    var overlay = createOverlay();
    var modal = document.getElementById("plexiscribe-dialog-content");
    if (!modal) return;

    tableId = tableId || "";

    modal.innerHTML =
        '<div class="plexiscribe-table-properties-dialog">' +
        '<h3 id="plexiscribe-dialog-title">Table Properties</h3>' +
        '<div class="find-replace-row"><label for="plexiscribe-table-id">Table ID:</label>' +
        '<input type="text" id="plexiscribe-table-id" class="plexiscribe-dialog-input" value="' + escapeAttr(tableId) + '" /></div>' +
        '<div class="find-replace-row"><label for="plexiscribe-table-rows">Rows:</label>' +
        '<input type="number" id="plexiscribe-table-rows" class="plexiscribe-dialog-input" value="1" min="1" /></div>' +
        '<div class="find-replace-row"><label for="plexiscribe-table-cols">Cols:</label>' +
        '<input type="number" id="plexiscribe-table-cols" class="plexiscribe-dialog-input" value="1" min="1" /></div>' +
        '<div class="find-replace-row"><label for="plexiscribe-table-border">Border Width:</label>' +
        '<input type="number" id="plexiscribe-table-border" class="plexiscribe-dialog-input" value="1" min="0" max="10" /></div>' +
        '<div class="find-replace-row"><label for="plexiscribe-table-padding">Cell Padding:</label>' +
        '<input type="number" id="plexiscribe-table-padding" class="plexiscribe-dialog-input" value="8" min="0" /></div>' +
        '<div class="find-replace-actions">' +
        '<button id="plexiscribe-table-apply" class="ribbon-btn">Apply</button>' +
        '<button id="plexiscribe-dialog-close" class="ribbon-btn">Cancel</button>' +
        '</div>' +
        '</div>';

    rememberOpener();
    openDialogOverlay(overlay);

    var applyBtn = document.getElementById("plexiscribe-table-apply");
    var closeBtn = document.getElementById("plexiscribe-dialog-close");

    if (applyBtn) {
        applyBtn.addEventListener("click", function () {
            var id = document.getElementById("plexiscribe-table-id");
            var rows = document.getElementById("plexiscribe-table-rows");
            var cols = document.getElementById("plexiscribe-table-cols");
            var border = document.getElementById("plexiscribe-table-border");
            var padding = document.getElementById("plexiscribe-table-padding");

            var html = '<table aria-label="Inserted table"' + (id && id.value ? ' id="' + escapeAttr(id.value) + '"' : '') + ' style="border-collapse:collapse;border:' + (border ? parseInt(border.value) || 1 : 1) + 'px solid #ccc;padding:' + (padding ? parseInt(padding.value) || 8 : 8) + 'px;"><thead><tr>';
            var r = parseInt(rows ? rows.value : 1) || 1;
            var c = parseInt(cols ? cols.value : 1) || 1;
            for (var cc = 0; cc < c; cc++) {
                html += '<th scope="col">Header</th>';
            }
            html += '</tr></thead><tbody>';
            for (var rr = 1; rr < r; rr++) {
                html += "<tr>";
                for (var cc2 = 0; cc2 < c; cc2++) {
                    html += "<td>Cell</td>";
                }
                html += "</tr>";
            }
            html += "</tbody></table>";
            replaceSelectionHtml(html);
            closeDialog();
        });
    }
    if (closeBtn) {
        closeBtn.addEventListener("click", closeDialog);
    }
}

function escapeAttr(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

// (end of file)