// Ribbon click/change wiring: maps data-action elements to editor commands.

import {
    applyInlineStyle,
    formatBlock,
    indentBlock,
    insertHorizontalRule,
    outdentBlock,
    replaceSelectionHtml,
    setBlockAlign,
    toggleInlineElement,
    toggleList,
    unlinkSelection,
    wrapSelectionInLink,
} from '../format.js';
import {
    insertToc,
    openDateTimePopover,
    openEquationPopover,
    openHeaderFooterDialog,
    openMailMergePopover,
    openSymbolPalette,
    openThesaurus,
} from './popovers.js';
import {
    promptColumns,
    promptImage,
    promptLink,
    promptMargins,
    promptPasteText,
    promptTable,
} from '../prompt-dialogs.js';
import { ensureAccessibleNames, setToggleActive, syncToggleState } from './a11y.js';
import { toggleOutline } from '../outline.js';
import { openProofingPanel } from '../proofing-panel.js';
// Image captions and pasted text are interpolated into innerHTML fragments,
// including quoted attributes such as `alt="..."`. Use the static escaper so a
// clobbered `window.escapeHtml` bridge cannot turn them into live markup.
import { escapeHtml } from '../../ui/sanitize.js';

function sanitizeImageUrl(url) {
    if (typeof url !== 'string') return null;
    var trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^\//i.test(trimmed)) return trimmed;
    if (/^data:image\//i.test(trimmed)) return trimmed;
    return null;
}

function sanitizeLinkUrl(url) {
    if (typeof url !== 'string') return null;
    var trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed) || /^\//i.test(trimmed) || /^mailto:/i.test(trimmed)) {
        return trimmed;
    }
    return null;
}

// Paste the system clipboard as plain text (escaped + newlines preserved),
// falling back to a text prompt when clipboard read permission is denied.
async function pasteClipboardText(editor) {
    if (!editor) return;
    var insert = function (text) {
        if (!text) return;
        replaceSelectionHtml(escapeHtml(text).replace(/\n/g, "<br>"));
    };
    var dialogFallback = async function () {
        var text = await promptPasteText();
        if (text) insert(text);
    };
    if (window.navigator && window.navigator.clipboard &&
        typeof window.navigator.clipboard.readText === "function") {
        try {
            insert(await window.navigator.clipboard.readText());
        } catch {
            await dialogFallback();
        }
    } else {
        await dialogFallback();
    }
}

function manager() {
    return (typeof window.PlexiscribeManager === "object" && window.PlexiscribeManager) || null;
}

export function wireRibbonActions() {
    var container = document.querySelector(".plexiscribe-ribbon");
    if (!container) return;
    ensureAccessibleNames(document);

    var tabs = Array.prototype.slice.call(container.querySelectorAll(".plexiscribe-ribbon-tab"));
    var tablist = container.querySelector(".plexiscribe-ribbon-tabs");
    if (tablist) tablist.setAttribute("role", "tablist");
    tabs.forEach(function (t) {
        var active = t.classList.contains("active");
        t.setAttribute("role", "tab");
        t.setAttribute("aria-selected", active ? "true" : "false");
        t.setAttribute("tabindex", active ? "0" : "-1");
    });
    container.querySelectorAll(".plexiscribe-ribbon-panel").forEach(function (p) {
        p.setAttribute("role", "tabpanel");
    });

    function editorElement() {
        var el = document.querySelector(".plexiscribe-editor");
        return el || null;
    }

    // Wire ribbon tab switching (Home / Insert / Layout / Review) so the
    // non-default tabs (including the Revision History action) are reachable.
    function selectRibbonTab(tab) {
        var target = tab.getAttribute("data-tab");
        tabs.forEach(function (t) {
            var active = t === tab;
            t.classList.toggle("active", active);
            t.setAttribute("aria-selected", active ? "true" : "false");
            t.setAttribute("tabindex", active ? "0" : "-1");
        });
        container.querySelectorAll(".plexiscribe-ribbon-panel").forEach(function (panel) {
            panel.classList.toggle("active", panel.getAttribute("data-panel") === target);
        });
    }

    tabs.forEach(function (tab) {
        tab.addEventListener("click", function () {
            selectRibbonTab(tab);
        });
    });

    // The tablist is a single Tab stop: arrows move focus between tabs (with
    // automatic activation) and Home/End jump to the first/last tab.
    if (tablist) {
        tablist.addEventListener("keydown", function (event) {
            var current = event.target.closest && event.target.closest(".plexiscribe-ribbon-tab");
            if (!current || tabs.indexOf(current) < 0) return;
            var index = tabs.indexOf(current);
            var next;
            switch (event.key) {
                case "ArrowRight": next = (index + 1) % tabs.length; break;
                case "ArrowLeft": next = (index - 1 + tabs.length) % tabs.length; break;
                case "Home": next = 0; break;
                case "End": next = tabs.length - 1; break;
                default: return;
            }
            event.preventDefault();
            selectRibbonTab(tabs[next]);
            tabs[next].focus();
        });
    }

    container.querySelectorAll("[data-action]").forEach(function (el) {
        el.addEventListener("click", async function (_e) {
            var action = el.dataset.action;
            var mgr = manager();
            switch (action) {
                case "undo":
                    if (mgr && typeof mgr.undo === "function") mgr.undo();
                    break;
                case "redo":
                    if (mgr && typeof mgr.redo === "function") mgr.redo();
                    break;
                case "bold":
                    toggleInlineElement("bold", editorElement());
                    break;
                case "italic":
                    toggleInlineElement("italic", editorElement());
                    break;
                case "underline":
                    toggleInlineElement("underline", editorElement());
                    break;
                case "strikethrough":
                    toggleInlineElement("strikeThrough", editorElement());
                    break;
                case "superscript":
                    toggleInlineElement("superscript", editorElement());
                    break;
                case "subscript":
                    toggleInlineElement("subscript", editorElement());
                    break;
                case "align-left":
                    setBlockAlign("left", editorElement());
                    break;
                case "align-center":
                    setBlockAlign("center", editorElement());
                    break;
                case "align-right":
                    setBlockAlign("right", editorElement());
                    break;
                case "align-justify":
                    setBlockAlign("justify", editorElement());
                    break;
                case "bullet-list":
                    toggleList("ul", editorElement());
                    break;
                case "numbered-list":
                    toggleList("ol", editorElement());
                    break;
                case "indent":
                    indentBlock(editorElement());
                    break;
                case "outdent":
                    outdentBlock(editorElement());
                    break;
                case "insert-hr":
                    insertHorizontalRule();
                    break;
                case "insert-code":
                    formatBlock("pre", editorElement());
                    break;
                case "insert-quote":
                    formatBlock("blockquote", editorElement());
                    break;
                case "insert-link": {
                    var link = await promptLink();
                    if (link) {
                        var trimmedUrl = sanitizeLinkUrl(link.url);
                        if (trimmedUrl) {
                            wrapSelectionInLink(trimmedUrl, link.text || null);
                        } else {
                            if (typeof window.showToast === "function") {
                                window.showToast("Invalid URL protocol. Only http, https, mailto, and relative paths are allowed.", "error");
                            }
                        }
                    }
                    break;
                }
                case "insert-image": {
                    var image = await promptImage();
                    if (image) {
                        var safeUrl = sanitizeImageUrl(image.url);
                        if (safeUrl) {
                            var alt = escapeHtml(String(image.caption || "").trim() || "Document image");
                            replaceSelectionHtml('<img src="' + escapeHtml(safeUrl) + '" alt="' + alt + '"/>');
                        } else {
                            if (typeof window.showToast === "function") {
                                window.showToast("Invalid image URL.", "error");
                            }
                        }
                    }
                    break;
                }
                case "insert-table": {
                    var size = await promptTable();
                    if (size) {
                        var tableHtml = '<table aria-label="Inserted table">';
                        for (var r = 0; r < size.rows; r++) {
                            tableHtml += "<tr>";
                            for (var c = 0; c < size.cols; c++) {
                                tableHtml += r === 0 ? '<th scope="col">Header</th>' : "<td>Cell</td>";
                            }
                            tableHtml += "</tr>";
                        }
                        tableHtml += "</table>";
                        replaceSelectionHtml(tableHtml);
                    }
                    break;
                }
                case "insert-page-break":
                    if (mgr && typeof mgr.insertPageBreak === "function") mgr.insertPageBreak();
                    else replaceSelectionHtml('<div style="page-break-before: always; margin: 0; padding: 0;"></div>');
                    break;
                case "insert-equation":
                    openEquationPopover(el);
                    break;
                case "insert-special-char":
                    openSymbolPalette(el);
                    break;
                case "insert-toc":
                    insertToc(editorElement());
                    break;
                case "mail-merge":
                    openMailMergePopover(el, editorElement());
                    break;
                case "insert-comment":
                case "add-comment":
                    if (mgr && typeof mgr.addComment === "function") {
                        mgr.addComment();
                    } else {
                        replaceSelectionHtml('<span style="background: rgba(99,102,241,0.2); border-bottom: 2px solid #6366f1; padding: 0 2px;" contenteditable="false">[Comment]</span>&nbsp;');
                    }
                    break;
                case "textcolor":
                    applyInlineStyle("foreColor", el.value, editorElement());
                    break;
                case "highlight":
                    applyInlineStyle("hiliteColor", el.value, editorElement());
                    break;
                case "export-html":
                    if (mgr && typeof mgr.exportDocument === "function") mgr.exportDocument("html");
                    break;
                case "export-pdf":
                    if (mgr && typeof mgr.exportDocument === "function") mgr.exportDocument("pdf");
                    break;
                case "export-md":
                    if (mgr && typeof mgr.exportDocument === "function") mgr.exportDocument("md");
                    break;
                case "export-txt":
                    if (mgr && typeof mgr.exportDocument === "function") mgr.exportDocument("txt");
                    break;
                case "print":
                    if (mgr && typeof mgr.printDocument === "function") mgr.printDocument();
                    break;
                case "zoom-in":
                    if (mgr && typeof mgr.changeZoom === "function") mgr.changeZoom(10);
                    break;
                case "zoom-out":
                    if (mgr && typeof mgr.changeZoom === "function") mgr.changeZoom(-10);
                    break;
                case "document-map":
                    toggleOutline();
                    break;
                case "toggle-ruler": {
                    var ruler = document.getElementById("plexiscribe-modal-ruler");
                    var visible = ruler ? ruler.classList.toggle("hidden") === false : false;
                    setToggleActive(el, visible);
                    break;
                }
                case "columns": {
                    var colCount = await promptColumns();
                    if (colCount == null) break;
                    var colEditor = editorElement();
                    if (colEditor) {
                        colEditor.style.columnCount = colCount > 1 ? String(colCount) : "auto";
                        colEditor.style.columnGap = "24px";
                    }
                    break;
                }
                case "print-layout":
                case "web-layout": {
                    var pageContainer = document.querySelector(".plexiscribe-page-container");
                    if (pageContainer) {
                        pageContainer.classList.toggle("plexiscribe-web-layout", action === "web-layout");
                        pageContainer.classList.toggle("plexiscribe-print-layout", action === "print-layout");
                    }
                    setToggleActive(el, true);
                    container.querySelectorAll('[data-action="print-layout"], [data-action="web-layout"]').forEach(function (btn) {
                        if (btn !== el) setToggleActive(btn, false);
                    });
                    break;
                }
                case "header-footer":
                    openHeaderFooterDialog(el);
                    break;
                case "word-count":
                    if (mgr && typeof mgr.showWordCount === "function") mgr.showWordCount();
                    break;
                case "spell-check": {
                    var spellEditor = editorElement();
                    if (spellEditor) openProofingPanel(spellEditor);
                    break;
                }
                case "history":
                    if (mgr && typeof mgr.openHistory === "function") mgr.openHistory();
                    break;
                case "track-changes":
                    if (mgr && typeof mgr.toggleTrackChanges === "function") mgr.toggleTrackChanges();
                    break;
                case "review-changes":
                    if (mgr && typeof mgr.openChangeReview === "function") mgr.openChangeReview();
                    break;
                case "accept-all":
                    if (mgr && typeof mgr.acceptAllChanges === "function") mgr.acceptAllChanges();
                    break;
                case "reject-all":
                    if (mgr && typeof mgr.rejectAllChanges === "function") mgr.rejectAllChanges();
                    break;
                case "thesaurus":
                    openThesaurus(el);
                    break;
                case "portrait":
                case "landscape":
                    if (mgr && typeof mgr.setOrientation === "function") mgr.setOrientation(action);
                    break;
                case "margins": {
                    var mm = await promptMargins();
                    if (mm != null && mgr && typeof mgr.setMargins === "function") {
                        mgr.setMargins(mm);
                    }
                    break;
                }
                case "page-size":
                    // Handled by the dedicated change listener below.
                    break;
                case "paste":
                    pasteClipboardText(editorElement());
                    break;
                case "find":
                    if (mgr && typeof mgr.findReplace === "function") mgr.findReplace(false);
                    break;
                case "replace":
                    if (mgr && typeof mgr.findReplace === "function") mgr.findReplace(true);
                    break;
                case "format-painter":
                    if (mgr && typeof mgr.formatPainter === "function") mgr.formatPainter();
                    break;
                case "clear-format":
                    if (mgr && typeof mgr.clearFormatting === "function") mgr.clearFormatting();
                    break;
                case "page-number":
                    if (mgr && typeof mgr.insertPageNumber === "function") mgr.insertPageNumber();
                    break;
                case "unlink":
                    unlinkSelection();
                    break;
                case "insert-date-time":
                    openDateTimePopover(el);
                    break;
                case "insert-footnote":
                    if (mgr && typeof mgr.insertNote === "function") mgr.insertNote("footnote");
                    break;
                case "insert-endnote":
                    if (mgr && typeof mgr.insertNote === "function") mgr.insertNote("endnote");
                    break;
                case "next-note":
                    if (mgr && typeof mgr.nextNote === "function") mgr.nextNote();
                    break;
                case "prev-note":
                    if (mgr && typeof mgr.prevNote === "function") mgr.prevNote();
                    break;
                case "show-notes":
                    if (mgr && typeof mgr.showNotes === "function") mgr.showNotes();
                    break;
            }
            syncToggleState(action, document);
        });
    });

    container.querySelectorAll('[data-action="font"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            applyInlineStyle("fontName", sel.value, editorElement());
        });
    });
    container.querySelectorAll('[data-action="fontsize"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            applyInlineStyle("fontSize", sel.value + "pt", editorElement());
        });
    });
    container.querySelectorAll('[data-action="style"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            var tag = "p";
            if (sel.value.indexOf("Heading 1") === 0) tag = "h1";
            else if (sel.value.indexOf("Heading 2") === 0) tag = "h2";
            else if (sel.value.indexOf("Heading 3") === 0) tag = "h3";
            else if (sel.value.indexOf("Heading 4") === 0) tag = "h4";
            else if (sel.value.indexOf("Heading 5") === 0) tag = "h5";
            else if (sel.value.indexOf("Heading 6") === 0) tag = "h6";
            else if (sel.value === "Quote") tag = "blockquote";
            else if (sel.value === "Code Block") tag = "pre";
            else if (sel.value === "Bullet List" || sel.value === "List Item") formatBlock("ul", editorElement());
            else if (sel.value === "Numbered List") formatBlock("ol", editorElement());
            if (tag === "p" || tag !== "ul" && tag !== "ol") {
                formatBlock(tag, editorElement());
            }
        });
    });
    container.querySelectorAll('[data-action="zoom"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            var level = parseInt(sel.value);
            if (!isNaN(level)) {
                var editor = document.querySelector(".plexiscribe-editor");
                if (editor) {
                    editor.style.transform = "scale(" + (level / 100) + ")";
                    editor.style.transformOrigin = "top center";
                }
            }
        });
    });
    container.querySelectorAll('[data-action="page-size"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            var mgr = manager();
            if (mgr && typeof mgr.setPageSize === "function") mgr.setPageSize(sel.value);
        });
    });
    container.querySelectorAll('[data-action="case-change"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            var mgr = manager();
            if (mgr && typeof mgr.changeCase === "function") mgr.changeCase(sel.value);
            sel.value = "sentence";
        });
    });
    container.querySelectorAll('[data-action="line-spacing"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            var mgr = manager();
            if (mgr && typeof mgr.setLineSpacing === "function") mgr.setLineSpacing(sel.value);
        });
    });
}
