import { FONTS, PARAGRAPH_STYLES, PAGE_SIZES } from './styles.js';
import {
  toggleInlineElement,
  applyInlineStyle,
  formatBlock,
  setBlockAlign,
  toggleList,
  indentBlock,
  outdentBlock,
  insertHorizontalRule,
  wrapSelectionInLink,
  replaceSelectionHtml,
  replaceSelectionText,
  unlinkSelection,
} from './format.js';
import { CASE_LABELS } from './case.js';
import { SYMBOL_CATEGORIES, escapeForHtml } from './symbols.js';
import { EQUATION_SECTIONS, renderEquation } from './equations.js';
import { spellcheckText, suggest } from './spellcheck.js';
import { findSynonyms } from './thesaurus.js';
import { buildTocHtml } from './toc.js';
import { parseCsv, parseJson, extractFields, mergeAll, missingFields } from './merge.js';

function sanitizeImageUrl(url) {
    if (typeof url !== 'string') return null;
    var trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^\//i.test(trimmed)) return trimmed;
    if (/^data:image\//i.test(trimmed)) return trimmed;
    return null;
}

function escapeHtml(text) {
    return String(text == null ? "" : text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// Paste the system clipboard as plain text (escaped + newlines preserved),
// falling back to a text prompt when clipboard read permission is denied.
function pasteClipboardText(editor) {
    if (!editor) return;
    var insert = function (text) {
        if (!text) return;
        replaceSelectionHtml(escapeHtml(text).replace(/\n/g, "<br>"));
    };
    var promptFallback = function () {
        var text = window.prompt("Paste text:");
        if (text) insert(text);
    };
    if (window.navigator && window.navigator.clipboard &&
        typeof window.navigator.clipboard.readText === "function") {
        window.navigator.clipboard.readText().then(insert).catch(promptFallback);
    } else {
        promptFallback();
    }
}

function createElement(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
        Object.keys(attrs).forEach(function (key) {
            if (key === "className") {
                el.className = attrs[key];
            } else if (key === "dataset") {
                Object.keys(attrs.dataset).forEach(function (dk) {
                    el.dataset[dk] = attrs.dataset[dk];
                });
            } else if (key.startsWith("data-")) {
                el.setAttribute(key, attrs[key]);
            } else if (key === "style" && typeof attrs[key] === "object") {
                Object.assign(el.style, attrs[key]);
            } else if (key === "innerHTML") {
                el.innerHTML = attrs[key];
            } else {
                el.setAttribute(key, attrs[key]);
            }
        });
    }
    if (children) {
        children.forEach(function (child) {
            if (typeof child === "string") {
                el.appendChild(document.createTextNode(child));
            } else if (child instanceof Node) {
                el.appendChild(child);
            }
        });
    }
    return el;
}

function buildFontPicker() {
    var allFonts = FONTS;
    var select = createElement("select", {
        className: "ribbon-select ribbon-font-select",
        dataset: { action: "font" },
        title: "Font",
    });
    allFonts.forEach(function (f) {
        var opt = document.createElement("option");
        opt.value = f.family;
        opt.textContent = f.family;
        select.appendChild(opt);
    });
    return select;
}

function buildFontSizePicker() {
    var sizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 42, 48, 54, 60, 72];
    var select = createElement("select", {
        className: "ribbon-select ribbon-size-select",
        dataset: { action: "fontsize" },
        title: "Size",
    });
    sizes.forEach(function (s) {
        var opt = document.createElement("option");
        opt.value = String(s);
        opt.textContent = String(s);
        select.appendChild(opt);
    });
    return select;
}

function buildStylePicker() {
    var select = createElement("select", {
        className: "ribbon-select",
        dataset: { action: "style" },
        title: "Paragraph Style",
    });
    PARAGRAPH_STYLES.forEach(function (style) {
        var opt = document.createElement("option");
        opt.value = style.id;
        opt.textContent = style.label;
        select.appendChild(opt);
    });
    return select;
}

function buildFormattingButtons() {
    var buttons = [
        { action: "bold", icon: "ph-text-bolder", title: "Bold" },
        { action: "italic", icon: "ph-text-italic", title: "Italic" },
        { action: "underline", icon: "ph-text-underline", title: "Underline" },
        { action: "strikethrough", icon: "ph-text-strikethrough", title: "Strikethrough" },
        { action: "superscript", icon: "ph-superscript", title: "Superscript" },
        { action: "subscript", icon: "ph-subscript", title: "Subscript" },
    ];
    return buttons.map(function (btn) {
        return createElement("button", {
            className: "ribbon-btn ribbon-btn-icon",
            dataset: { action: btn.action },
            title: btn.title,
            innerHTML: '<i class="ph ' + btn.icon + '"></i>',
        });
    });
}

function getGroup(label, children) {
    var group = createElement("div", { className: "ribbon-group" });
    var labelEl = createElement("div", { className: "ribbon-group-label" }, [document.createTextNode(label)]);
    var content = createElement("div", { className: "ribbon-group-content" }, children);
    group.appendChild(labelEl);
    group.appendChild(content);
    return group;
}

function buildHomeTab(container, _editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel active",
        dataset: { panel: "home" },
    });

    var clipboardChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "undo" }, title: "Undo", innerHTML: '<i class="ph ph-arrow-counter-clockwise"></i><span>Undo</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "redo" }, title: "Redo", innerHTML: '<i class="ph ph-arrow-clockwise"></i><span>Redo</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "paste" }, title: "Paste", innerHTML: '<i class="ph ph-clipboard"></i><span>Paste</span>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "format-painter" }, title: "Format Painter", innerHTML: '<i class="ph ph-paint-brush"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "clear-format" }, title: "Clear All Formatting", innerHTML: '<i class="ph ph-text-t-slash"></i>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "find" }, title: "Find (Ctrl+F)", innerHTML: '<i class="ph ph-magnifying-glass"></i><span>Find</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "replace" }, title: "Replace (Ctrl+H)", innerHTML: '<i class="ph ph-arrows-left-right"></i><span>Replace</span>' }),
    ];
    panel.appendChild(getGroup("Clipboard", clipboardChildren));

    var casePicker = createElement("select", {
        className: "ribbon-select",
        dataset: { action: "case-change" },
        title: "Change Case",
    });
    Object.keys(CASE_LABELS).forEach(function (mode) {
        var opt = document.createElement("option");
        opt.value = mode;
        opt.textContent = CASE_LABELS[mode];
        casePicker.appendChild(opt);
    });

    var fontChildren = [
        buildFontPicker(),
        buildFontSizePicker(),
    ].concat(buildFormattingButtons()).concat([
        createElement("input", { type: "color", className: "ribbon-color", dataset: { action: "textcolor" }, title: "Text Color", value: "#e6e6e6" }),
        createElement("input", { type: "color", className: "ribbon-color", dataset: { action: "highlight" }, title: "Highlight", value: "#fef08a" }),
        casePicker,
    ]);
    panel.appendChild(getGroup("Font", fontChildren));

    var lineSpacingPicker = createElement("select", {
        className: "ribbon-select",
        dataset: { action: "line-spacing" },
        title: "Line Spacing",
    });
    [
        { value: "1", label: "Single" },
        { value: "1.15", label: "1.15" },
        { value: "1.5", label: "1.5" },
        { value: "2", label: "Double" },
    ].forEach(function (s) {
        var opt = document.createElement("option");
        opt.value = s.value;
        opt.textContent = s.label;
        lineSpacingPicker.appendChild(opt);
    });

    var alignmentChildren = [
        buildStylePicker(),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "align-left" }, title: "Align Left", innerHTML: '<i class="ph ph-text-align-left"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "align-center" }, title: "Center", innerHTML: '<i class="ph ph-text-align-center"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "align-right" }, title: "Align Right", innerHTML: '<i class="ph ph-text-align-right"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "align-justify" }, title: "Justify", innerHTML: '<i class="ph ph-text-align-justify"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "bullet-list" }, title: "Bullet List", innerHTML: '<i class="ph ph-list-bullets"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "numbered-list" }, title: "Numbered List", innerHTML: '<i class="ph ph-list-numbers"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "indent" }, title: "Indent", innerHTML: '<i class="ph ph-text-indent"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "outdent" }, title: "Outdent", innerHTML: '<i class="ph ph-text-outdent"></i>' }),
        lineSpacingPicker,
    ];
    panel.appendChild(getGroup("Paragraph", alignmentChildren));

    container.appendChild(panel);
    return panel;
}

function buildInsertTab(container, _editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel",
        dataset: { panel: "insert" },
    });

    var elementsChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-table" }, title: "Table", innerHTML: '<i class="ph ph-table"></i><span>Table</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-image" }, title: "Image", innerHTML: '<i class="ph ph-image"></i><span>Image</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-link" }, title: "Link", innerHTML: '<i class="ph ph-link"></i><span>Link</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "unlink" }, title: "Remove Link", innerHTML: '<i class="ph ph-link-break"></i><span>Unlink</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-date-time" }, title: "Date & Time", innerHTML: '<i class="ph ph-calendar"></i><span>Date & Time</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-hr" }, title: "Divider", innerHTML: '<i class="ph ph-minus"></i><span>Divider</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-code" }, title: "Code Block", innerHTML: '<i class="ph ph-code"></i><span>Code</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-quote" }, title: "Quote", innerHTML: '<i class="ph ph-quotes"></i><span>Quote</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-page-break" }, title: "Page Break", innerHTML: '<i class="ph ph-page-break"></i><span>Page Break</span>' }),
    ];
    panel.appendChild(getGroup("Elements", elementsChildren));

    var specialChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-equation" }, title: "Equation", innerHTML: '<i class="ph ph-math-operations"></i><span>Equation</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-special-char" }, title: "Special Character", innerHTML: '<i class="ph ph-symbol"></i><span>Symbol</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-comment" }, title: "Comment", innerHTML: '<i class="ph ph-chat-circle-text"></i><span>Comment</span>' }),
    ];
    panel.appendChild(getGroup("Special", specialChildren));

    var referencesChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-toc" }, title: "Table of Contents", innerHTML: '<i class="ph ph-list-numbers"></i><span>Table of Contents</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "mail-merge" }, title: "Mail Merge", innerHTML: '<i class="ph ph-users-three"></i><span>Mail Merge</span>' }),
    ];
    panel.appendChild(getGroup("References", referencesChildren));

    container.appendChild(panel);
    return panel;
}

function buildLayoutTab(container, _editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel",
        dataset: { panel: "layout" },
    });

    var pageSizeOptions = PAGE_SIZES.map(function (ps) {
        return '<option value="' + ps.id + '"' + (ps.id === "A4" ? ' selected' : '') + ">" + ps.label + "</option>";
    }).join("");
    var zoomOptions = [50, 75, 100, 125, 150, 200].map(function (z) {
        return "<option value=\"" + z + "\"" + (z === 100 ? " selected" : "") + ">" + z + "%</option>";
    }).join("");

    var pageSetupChildren = [
        createElement("select", { className: "ribbon-select", dataset: { action: "page-size" }, title: "Page Size", innerHTML: pageSizeOptions }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "portrait" }, title: "Portrait", innerHTML: '<i class="ph ph-phone-portrait"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "landscape" }, title: "Landscape", innerHTML: '<i class="ph ph-phone-landscape"></i>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "margins" }, title: "Margins", innerHTML: '<i class="ph ph-frame-corners"></i><span>Margins</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "columns" }, title: "Columns", innerHTML: '<i class="ph ph-columns"></i><span>Columns</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "header-footer" }, title: "Header & Footer", innerHTML: '<i class="ph ph-text-aa"></i><span>Header & Footer</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "page-number" }, title: "Page Number", innerHTML: '<i class="ph ph-hash"></i><span>Page Number</span>' }),
    ];
    panel.appendChild(getGroup("Page Setup", pageSetupChildren));

    var viewChildren = [
        createElement("button", { className: "ribbon-btn ribbon-btn-icon active", dataset: { action: "print-layout" }, title: "Print Layout", innerHTML: '<i class="ph ph-file-text"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "web-layout" }, title: "Web Layout", innerHTML: '<i class="ph ph-globe"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "toggle-ruler" }, title: "Ruler", innerHTML: '<i class="ph ph-ruler"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "zoom-in" }, title: "Zoom In", innerHTML: '<i class="ph ph-magnifying-glass-plus"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "zoom-out" }, title: "Zoom Out", innerHTML: '<i class="ph ph-magnifying-glass-minus"></i>' }),
        createElement("select", { className: "ribbon-select", dataset: { action: "zoom" }, title: "Zoom Level", innerHTML: zoomOptions }),
    ];
    panel.appendChild(getGroup("View", viewChildren));

    container.appendChild(panel);
    return panel;
}

function buildReviewTab(container, _editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel",
        dataset: { panel: "review" },
    });

    var proofingChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "spell-check" }, title: "Spell Check", innerHTML: '<i class="ph ph-spell-check"></i><span>Spell Check</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "word-count" }, title: "Word Count", innerHTML: '<i class="ph ph-text-t"></i><span>Word Count</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "thesaurus" }, title: "Thesaurus", innerHTML: '<i class="ph ph-book-open-text"></i><span>Thesaurus</span>' }),
    ];
    panel.appendChild(getGroup("Proofing", proofingChildren));

    var changesChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "history" }, title: "Revision History", innerHTML: '<i class="ph ph-clock-counter-clockwise"></i><span>History</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "track-changes" }, title: "Track Changes", innerHTML: '<i class="ph ph-pencil-line"></i><span>Track Changes</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "accept-all" }, title: "Accept All Changes", innerHTML: '<i class="ph ph-check-circle"></i><span>Accept All</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "reject-all" }, title: "Reject All Changes", innerHTML: '<i class="ph ph-x-circle"></i><span>Reject All</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "add-comment" }, title: "Comment", innerHTML: '<i class="ph ph-chat-circle-text"></i><span>Comment</span>' }),
    ];
    panel.appendChild(getGroup("Changes", changesChildren));

var exportChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "export-html" }, title: "Export HTML", innerHTML: '<i class="ph ph-file-html"></i><span>HTML</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "export-pdf" }, title: "Export PDF", innerHTML: '<i class="ph ph-file-pdf"></i><span>PDF</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "export-md" }, title: "Export Markdown", innerHTML: '<i class="ph ph-file-code"></i><span>Markdown</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "export-txt" }, title: "Export Text", innerHTML: '<i class="ph ph-file-text"></i><span>Text</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "print" }, title: "Print", innerHTML: '<i class="ph ph-printer"></i><span>Print</span>' }),
    ];
    panel.appendChild(getGroup("Export", exportChildren));

    container.appendChild(panel);
    return panel;
}

function buildReferencesTab(container, _editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel",
        dataset: { panel: "references" },
    });

    var footnotesChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-footnote" }, title: "Insert footnote at the cursor", innerHTML: '<i class="ph ph-arrow-down-left"></i><span>Footnote</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-endnote" }, title: "Insert endnote at the cursor", innerHTML: '<i class="ph ph-arrow-down-right"></i><span>Endnote</span>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "prev-note" }, title: "Previous note", innerHTML: '<i class="ph ph-arrow-up"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "next-note" }, title: "Next note", innerHTML: '<i class="ph ph-arrow-down"></i>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "show-notes" }, title: "Show notes", innerHTML: '<i class="ph ph-list-numbers"></i><span>Show Notes</span>' }),
    ];
    panel.appendChild(getGroup("Footnotes", footnotesChildren));

    container.appendChild(panel);
    return panel;
}

// ---- Popover + proofing helpers (real implementations, not stubs) ----

var _popoverEl = null;
var _ignoredWords = {};

function closePopover() {
    if (_popoverEl) {
        if (_popoverEl._cleanup) _popoverEl._cleanup();
        if (_popoverEl.parentNode) _popoverEl.parentNode.removeChild(_popoverEl);
    }
    _popoverEl = null;
}

function showPopover(anchor, contentNode) {
    closePopover();
    var pop = document.createElement("div");
    pop.className = "plexiscribe-popover";
    pop.setAttribute("role", "dialog");
    pop.appendChild(contentNode);
    document.body.appendChild(pop);

    var rect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    pop.style.position = "fixed";
    pop.style.top = ((rect ? rect.bottom : 120) + 6) + "px";
    var left = rect ? rect.left : 120;
    pop.style.left = Math.max(8, Math.min(left, window.innerWidth - 340)) + "px";

    function onOutsideClick(e) {
        if (pop.contains(e.target)) return;
        if (anchor && anchor.contains(e.target)) return;
        closePopover();
    }
    function onEscape(e) {
        if (e.key === "Escape") closePopover();
    }
    // Defer so the opening click does not immediately close it.
    setTimeout(function () {
        document.addEventListener("mousedown", onOutsideClick);
        document.addEventListener("keydown", onEscape);
    }, 0);
    pop._cleanup = function () {
        document.removeEventListener("mousedown", onOutsideClick);
        document.removeEventListener("keydown", onEscape);
    };
    _popoverEl = pop;
    return pop;
}

function buildSymbolButton(symbol, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "plexiscribe-symbol-btn";
    btn.textContent = symbol;
    btn.title = symbol;
    btn.addEventListener("click", onClick);
    return btn;
}

function openSymbolPalette(anchor) {
    var container = document.createElement("div");
    container.className = "plexiscribe-symbol-palette";
    SYMBOL_CATEGORIES.forEach(function (cat) {
        var title = document.createElement("div");
        title.className = "plexiscribe-symbol-cat";
        title.textContent = cat.label;
        container.appendChild(title);
        var grid = document.createElement("div");
        grid.className = "plexiscribe-symbol-grid";
        cat.symbols.forEach(function (symbol) {
            grid.appendChild(buildSymbolButton(symbol, function () {
                replaceSelectionHtml(escapeForHtml(symbol));
                closePopover();
            }));
        });
        container.appendChild(grid);
    });
    showPopover(anchor, container);
}

function openEquationPopover(anchor) {
    var container = document.createElement("div");
    container.className = "plexiscribe-equation-popover";

    var title = document.createElement("div");
    title.className = "plexiscribe-popover-title";
    title.textContent = "Insert equation";
    container.appendChild(title);

    var input = document.createElement("input");
    input.type = "text";
    input.className = "plexiscribe-equation-input";
    input.placeholder = "e.g. x^2 + sqrt(y), frac(a,b), pi";
    container.appendChild(input);

    var insertBtn = document.createElement("button");
    insertBtn.type = "button";
    insertBtn.className = "ribbon-btn";
    insertBtn.textContent = "Insert";
    container.appendChild(insertBtn);

    function doInsert() {
        var expr = input.value.trim();
        if (!expr) return;
        replaceSelectionHtml(renderEquation(expr));
        closePopover();
    }
    insertBtn.addEventListener("click", doInsert);
    input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") doInsert();
    });

    EQUATION_SECTIONS.forEach(function (section) {
        var catTitle = document.createElement("div");
        catTitle.className = "plexiscribe-symbol-cat";
        catTitle.textContent = section.label;
        container.appendChild(catTitle);
        var grid = document.createElement("div");
        grid.className = "plexiscribe-symbol-grid";
        section.symbols.forEach(function (symbol) {
            grid.appendChild(buildSymbolButton(symbol, function () {
                input.value += symbol;
                input.focus();
            }));
        });
        container.appendChild(grid);
    });

    showPopover(anchor, container);
    setTimeout(function () { input.focus(); }, 0);
}

function wrapMisspellingsInNode(node) {
    var text = node.textContent || "";
    if (!text.trim()) return;
    var results = spellcheckText(text).filter(function (r) {
        return !_ignoredWords[r.word.toLowerCase()];
    });
    if (!results.length) return;
    var parent = node.parentNode;
    if (!parent) return;
    var fragment = document.createDocumentFragment();
    var cursor = 0;
    results.forEach(function (r) {
        if (r.start < cursor || r.end <= r.start) return;
        if (r.start > cursor) {
            fragment.appendChild(document.createTextNode(text.slice(cursor, r.start)));
        }
        var span = document.createElement("span");
        span.className = "plexiscribe-misspelled";
        span.textContent = text.slice(r.start, r.end);
        fragment.appendChild(span);
        cursor = r.end;
    });
    if (cursor < text.length) {
        fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }
    parent.replaceChild(fragment, node);
}

function clearMisspellings(editor) {
    editor.querySelectorAll(".plexiscribe-misspelled").forEach(function (span) {
        var parent = span.parentNode;
        if (!parent) return;
        span.replaceWith(document.createTextNode(span.textContent));
        parent.normalize();
    });
}

function highlightMisspellings(editor) {
    clearMisspellings(editor);
    var textNodes = [];
    var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) textNodes.push(node);
    textNodes.forEach(wrapMisspellingsInNode);
}

function replaceMisspelled(editor, word, replacement) {
    editor.querySelectorAll(".plexiscribe-misspelled").forEach(function (span) {
        if (span.textContent.toLowerCase() === word.toLowerCase()) {
            span.replaceWith(document.createTextNode(replacement));
        }
    });
    editor.normalize();
}

function ignoreMisspelled(editor, word) {
    _ignoredWords[word.toLowerCase()] = true;
    editor.querySelectorAll(".plexiscribe-misspelled").forEach(function (span) {
        if (span.textContent.toLowerCase() === word.toLowerCase()) {
            span.replaceWith(document.createTextNode(span.textContent));
        }
    });
    editor.normalize();
}

function openSpellCheckPanel(anchor, editor) {
    highlightMisspellings(editor);
    var container = document.createElement("div");
    container.className = "plexiscribe-spell-panel";

    var byWord = {};
    editor.querySelectorAll(".plexiscribe-misspelled").forEach(function (span) {
        var key = span.textContent.toLowerCase();
        if (!byWord[key]) byWord[key] = { word: span.textContent, count: 0 };
        byWord[key].count++;
    });

    var title = document.createElement("div");
    title.className = "plexiscribe-popover-title";
    var keys = Object.keys(byWord);
    title.textContent = keys.length ? ("Spelling: " + keys.length + " distinct issue(s)") : "No misspellings found";
    container.appendChild(title);

    keys.sort().forEach(function (key) {
        var entry = byWord[key];
        var suggestions = suggest(entry.word);
        var row = document.createElement("div");
        row.className = "plexiscribe-spell-row";

        var wordEl = document.createElement("span");
        wordEl.className = "plexiscribe-spell-word";
        wordEl.textContent = entry.word;
        row.appendChild(wordEl);

        var actions = document.createElement("div");
        actions.className = "plexiscribe-spell-actions";

        if (suggestions.length) {
            suggestions.forEach(function (s) {
                var b = document.createElement("button");
                b.type = "button";
                b.className = "plexiscribe-spell-fix";
                b.textContent = s;
                b.addEventListener("click", function () {
                    replaceMisspelled(editor, entry.word, s);
                    openSpellCheckPanel(anchor, editor);
                });
                actions.appendChild(b);
            });
        } else {
            var none = document.createElement("span");
            none.className = "plexiscribe-spell-no-suggest";
            none.textContent = "No suggestions";
            actions.appendChild(none);
        }

        var ignore = document.createElement("button");
        ignore.type = "button";
        ignore.className = "plexiscribe-spell-ignore";
        ignore.textContent = "Ignore";
        ignore.addEventListener("click", function () {
            ignoreMisspelled(editor, entry.word);
            openSpellCheckPanel(anchor, editor);
        });
        actions.appendChild(ignore);

        row.appendChild(actions);
        container.appendChild(row);
    });

    var done = document.createElement("button");
    done.type = "button";
    done.className = "ribbon-btn plexiscribe-spell-done";
    done.textContent = "Done";
    done.addEventListener("click", function () {
        clearMisspellings(editor);
        closePopover();
    });
    container.appendChild(done);

    showPopover(anchor, container);
}

function expandSelectionToWord(range) {
    if (!range.collapsed) return range;
    var node = range.startContainer;
    if (node.nodeType !== 3) return range;
    var text = node.textContent;
    var start = range.startOffset;
    var end = range.endOffset;
    while (start > 0 && /[A-Za-z']/.test(text[start - 1])) start--;
    while (end < text.length && /[A-Za-z']/.test(text[end])) end++;
    if (start !== end) {
        range.setStart(node, start);
        range.setEnd(node, end);
    }
    return range;
}

function replaceRangeWithText(range, text) {
    if (!range) return;
    var sel = window.getSelection();
    range.deleteContents();
    var node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
}

function openThesaurus(anchor) {
    var sel = window.getSelection();
    var range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (range) expandSelectionToWord(range);
    var raw = range ? range.toString().trim() : "";
    var word = raw.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, "");

    var container = document.createElement("div");
    container.className = "plexiscribe-thesaurus-popover";

    var title = document.createElement("div");
    title.className = "plexiscribe-popover-title";
    title.textContent = "Thesaurus: " + (word || "(no word selected)");
    container.appendChild(title);

    var synonyms = word ? findSynonyms(word) : [];
    if (!synonyms.length) {
        var empty = document.createElement("div");
        empty.className = "plexiscribe-popover-empty";
        empty.textContent = word ? ("No synonyms found for \"" + word + "\".") : "Select or place the caret in a word first.";
        container.appendChild(empty);
    } else {
        var list = document.createElement("div");
        list.className = "plexiscribe-thesaurus-list";
        synonyms.forEach(function (syn) {
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "plexiscribe-thesaurus-item";
            btn.textContent = syn;
            btn.addEventListener("click", function () {
                replaceRangeWithText(range, syn);
                closePopover();
            });
            list.appendChild(btn);
        });
        container.appendChild(list);
    }

    showPopover(anchor, container);
}

function insertToc(editor) {
    if (!editor) return;
    var headings = [];
    var seen = {};
    editor.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach(function (h) {
        var text = (h.textContent || "").trim();
        if (!text) return;
        var level = Number(h.tagName.charAt(1));
        var base = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";
        var id = base;
        var n = 2;
        while (seen[id]) id = base + "-" + n++;
        seen[id] = true;
        h.id = id;
        headings.push({ level: level, text: text, id: id });
    });
    if (!headings.length) {
        if (typeof window.showToast === "function") window.showToast("No headings found — add Heading 1–6 first.", "info");
        return;
    }
    replaceSelectionHtml(buildTocHtml(headings, "Contents"));
    if (typeof window.showToast === "function") window.showToast("Table of contents inserted.", "success");
}

function openMailMergePopover(anchor, editor) {
    var container = document.createElement("div");
    container.className = "plexiscribe-mailmerge-popover";

    var title = document.createElement("div");
    title.className = "plexiscribe-popover-title";
    title.textContent = "Mail merge";
    container.appendChild(title);

    var label = document.createElement("div");
    label.className = "plexiscribe-symbol-cat";
    label.textContent = "Paste CSV or JSON data source";
    container.appendChild(label);

    var textarea = document.createElement("textarea");
    textarea.className = "plexiscribe-mailmerge-input";
    textarea.rows = 6;
    textarea.placeholder = "Name,City\nAlice,Paris\nBob,London";
    container.appendChild(textarea);

    var btnRow = document.createElement("div");
    btnRow.className = "plexiscribe-mailmerge-actions";
    var previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "ribbon-btn";
    previewBtn.textContent = "Preview";
    btnRow.appendChild(previewBtn);
    var applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "ribbon-btn";
    applyBtn.textContent = "Insert merged results";
    btnRow.appendChild(applyBtn);
    container.appendChild(btnRow);

    var result = document.createElement("div");
    result.className = "plexiscribe-mailmerge-result";
    container.appendChild(result);

    function parseSource(raw) {
        var trimmed = String(raw == null ? "" : raw).trim();
        if (!trimmed) return [];
        if (trimmed.charAt(0) === "[" || trimmed.charAt(0) === "{") return parseJson(trimmed);
        return parseCsv(trimmed);
    }

    function renderPreview() {
        var rows = parseSource(textarea.value);
        if (rows === null) {
            result.textContent = "Invalid JSON.";
            return;
        }
        if (!rows.length) {
            result.textContent = "No rows parsed. Paste CSV or JSON first.";
            return;
        }
        var bodyText = editor ? (editor.textContent || "") : "";
        var fields = extractFields(bodyText);
        var missing = missingFields(bodyText, rows);
        var merged = mergeAll(bodyText, rows, 3);

        result.innerHTML = "";
        var meta = document.createElement("div");
        meta.className = "plexiscribe-mailmerge-meta";
        meta.textContent = rows.length + " row(s). Fields: " + (fields.length ? fields.join(", ") : "(none — add {{Field}} tokens)") +
            (missing.length ? ". Missing from data: " + missing.join(", ") : "");
        result.appendChild(meta);

        merged.forEach(function (doc, i) {
            var block = document.createElement("div");
            block.className = "plexiscribe-mailmerge-preview";
            var label2 = document.createElement("div");
            label2.className = "plexiscribe-mailmerge-preview-label";
            label2.textContent = "Record " + (i + 1);
            block.appendChild(label2);
            block.appendChild(document.createTextNode(doc));
            result.appendChild(block);
        });
    }

    previewBtn.addEventListener("click", renderPreview);

    applyBtn.addEventListener("click", function () {
        if (!editor) return;
        var rows = parseSource(textarea.value);
        if (!rows || !rows.length) {
            if (typeof window.showToast === "function") window.showToast("No rows to merge.", "warning");
            return;
        }
        var merged = mergeAll(editor.innerHTML, rows, 200);
        editor.innerHTML = merged.map(function (html) {
            return "<div>" + html + "</div>";
        }).join('<div style="page-break-after: always;"></div>');
        closePopover();
        if (typeof window.showToast === "function") window.showToast("Merged " + merged.length + " record(s).", "success");
    });

    showPopover(anchor, container);
}

function openHeaderFooterDialog(anchor) {
    var mgr = (typeof window.PlexiscribeManager === "object" && window.PlexiscribeManager) || {};
    var current = typeof mgr.getHeaderFooter === "function" ? mgr.getHeaderFooter() : { header: "", footer: "" };

    var container = document.createElement("div");
    container.className = "plexiscribe-headerfooter-popover";

    var title = document.createElement("div");
    title.className = "plexiscribe-popover-title";
    title.textContent = "Header & footer";
    container.appendChild(title);

    function field(labelText, value) {
        var label = document.createElement("div");
        label.className = "plexiscribe-symbol-cat";
        label.textContent = labelText;
        container.appendChild(label);
        var input = document.createElement("input");
        input.type = "text";
        input.className = "plexiscribe-equation-input";
        input.value = value || "";
        input.placeholder = "Repeats on every printed page";
        container.appendChild(input);
        return input;
    }

    var headerInput = field("Header text", current.header);
    var footerInput = field("Footer text", current.footer);

    var actions = document.createElement("div");
    actions.className = "plexiscribe-mailmerge-actions";

    var pageNumber = document.createElement("button");
    pageNumber.type = "button";
    pageNumber.className = "ribbon-btn";
    pageNumber.textContent = "Page number";
    pageNumber.title = "Insert {PAGE} into the footer";
    pageNumber.addEventListener("click", function () {
        var target = footerInput;
        var current = target.value;
        target.value = current ? current + "  {PAGE}" : "{PAGE}";
        target.focus();
    });
    actions.appendChild(pageNumber);

    var save = document.createElement("button");
    save.type = "button";
    save.className = "ribbon-btn";
    save.textContent = "Save";
    save.addEventListener("click", function () {
        if (typeof mgr.setHeaderFooter === "function") {
            mgr.setHeaderFooter(headerInput.value, footerInput.value);
        }
        closePopover();
    });
    actions.appendChild(save);

    var clear = document.createElement("button");
    clear.type = "button";
    clear.className = "ribbon-btn";
    clear.textContent = "Clear";
    clear.addEventListener("click", function () {
        headerInput.value = "";
        footerInput.value = "";
        if (typeof mgr.setHeaderFooter === "function") {
            mgr.setHeaderFooter("", "");
        }
        closePopover();
    });
    actions.appendChild(clear);
    container.appendChild(actions);

    showPopover(anchor, container);
    setTimeout(function () { headerInput.focus(); }, 0);
}

function openDateTimePopover(anchor) {
    var container = document.createElement("div");
    container.className = "plexiscribe-headerfooter-popover";

    var title = document.createElement("div");
    title.className = "plexiscribe-popover-title";
    title.textContent = "Date & time";
    container.appendChild(title);

    var now = new Date();
    var formats = [
        now.toLocaleDateString(),
        now.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }),
        now.toLocaleTimeString(),
        now.toLocaleString(),
    ];
    formats.forEach(function (value) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ribbon-btn";
        btn.textContent = value;
        btn.addEventListener("click", function () {
            replaceSelectionText(value);
            closePopover();
        });
        container.appendChild(btn);
    });

    showPopover(anchor, container);
}

function wireRibbonActions() {
    var container = document.querySelector(".plexiscribe-ribbon");
    if (!container) return;

    function editorElement() {
        var el = document.querySelector(".plexiscribe-editor");
        return el || null;
    }

    // Wire ribbon tab switching (Home / Insert / Layout / Review) so the
    // non-default tabs (including the Revision History action) are reachable.
    container.querySelectorAll(".plexiscribe-ribbon-tab").forEach(function (tab) {
        tab.addEventListener("click", function () {
            var target = tab.getAttribute("data-tab");
            container.querySelectorAll(".plexiscribe-ribbon-tab").forEach(function (t) {
                t.classList.toggle("active", t === tab);
            });
            container.querySelectorAll(".plexiscribe-ribbon-panel").forEach(function (panel) {
                panel.classList.toggle("active", panel.getAttribute("data-panel") === target);
            });
        });
    });

    container.querySelectorAll("[data-action]").forEach(function (el) {
        el.addEventListener("click", function (_e) {
            var action = el.dataset.action;
            switch (action) {
                case "undo":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.undo === "function") {
                        window.PlexiscribeManager.undo();
                    }
                    break;
                case "redo":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.redo === "function") {
                        window.PlexiscribeManager.redo();
                    }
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
                     var url = prompt("Enter URL:");
                     if (url) {
                         var trimmedUrl = url.trim();
                         if (/^https?:\/\//i.test(trimmedUrl) || /^\//i.test(trimmedUrl) || /^mailto:/i.test(trimmedUrl)) {
                             wrapSelectionInLink(trimmedUrl);
                         } else {
                             if (typeof window.showToast === "function") {
                                 window.showToast("Invalid URL protocol. Only http, https, mailto, and relative paths are allowed.", "error");
                             }
                         }
                     }
                     break;
                 }
case "insert-image": {
                     var imgUrl = prompt("Enter image URL:");
                     if (imgUrl) {
                         var safeUrl = sanitizeImageUrl(imgUrl);
                         if (safeUrl) {
                             replaceSelectionHtml('<img src="' + escapeHtml(safeUrl) + '" alt=""/>');
                         } else {
                             if (typeof window.showToast === "function") {
                                 window.showToast("Invalid image URL.", "error");
                             }
                         }
                     }
                     break;
                 }
                case "insert-table": {
                    var cols = prompt("Number of columns:", "3");
                    var rows = prompt("Number of rows:", "3");
                    if (cols && rows) {
                        var tableHtml = "<table>";
                        for (var r = 0; r < parseInt(rows); r++) {
                            tableHtml += "<tr>";
                            for (var c = 0; c < parseInt(cols); c++) {
                                tableHtml += r === 0 ? "<th>Header</th>" : "<td>Cell</td>";
                            }
                            tableHtml += "</tr>";
                        }
                        tableHtml += "</table>";
                        replaceSelectionHtml(tableHtml);
                    }
                    break;
                }
                case "insert-page-break":
                    replaceSelectionHtml('<div style="page-break-before: always; margin: 0; padding: 0;"></div>');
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
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.addComment === "function") {
                        window.PlexiscribeManager.addComment();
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
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.exportDocument === "function") {
                        window.PlexiscribeManager.exportDocument("html");
                    }
                    break;
                case "export-pdf":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.exportDocument === "function") {
                        window.PlexiscribeManager.exportDocument("pdf");
                    }
                    break;
                case "export-md":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.exportDocument === "function") {
                        window.PlexiscribeManager.exportDocument("md");
                    }
                    break;
                case "export-txt":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.exportDocument === "function") {
                        window.PlexiscribeManager.exportDocument("txt");
                    }
                    break;
                case "print":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.printDocument === "function") {
                        window.PlexiscribeManager.printDocument();
                    }
                    break;
                case "zoom-in":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.changeZoom === "function") {
                        window.PlexiscribeManager.changeZoom(10);
                    }
                    break;
                case "zoom-out":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.changeZoom === "function") {
                        window.PlexiscribeManager.changeZoom(-10);
                    }
                    break;
                case "toggle-ruler":
                    var ruler = document.getElementById("plexiscribe-modal-ruler");
                    if (ruler) ruler.classList.toggle("hidden");
                    break;
                case "columns": {
                    var colInput = prompt("Number of columns (1-4):", "1");
                    var colCount = parseInt(colInput, 10);
                    if (isNaN(colCount) || colCount < 1) colCount = 1;
                    if (colCount > 4) colCount = 4;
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
                    if (pageContainer) pageContainer.classList.toggle("plexiscribe-web-layout", action === "web-layout");
                    break;
                }
                case "header-footer":
                    openHeaderFooterDialog(el);
                    break;
                case "word-count":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.showWordCount === "function") {
                        window.PlexiscribeManager.showWordCount();
                    }
                    break;
                case "spell-check": {
                    var spellEditor = editorElement();
                    if (spellEditor) openSpellCheckPanel(el, spellEditor);
                    break;
                }
                case "history":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.openHistory === "function") {
                        window.PlexiscribeManager.openHistory();
                    }
                    break;
                case "track-changes":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.toggleTrackChanges === "function") {
                        window.PlexiscribeManager.toggleTrackChanges();
                    }
                    break;
                case "accept-all":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.acceptAllChanges === "function") {
                        window.PlexiscribeManager.acceptAllChanges();
                    }
                    break;
                case "reject-all":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.rejectAllChanges === "function") {
                        window.PlexiscribeManager.rejectAllChanges();
                    }
                    break;
                case "thesaurus":
                    openThesaurus(el);
                    break;
                case "portrait":
                case "landscape":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.setOrientation === "function") {
                        window.PlexiscribeManager.setOrientation(action);
                    }
                    break;
                case "margins": {
                    var mm = prompt("Margins (mm):", "20");
                    if (mm != null && typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.setMargins === "function") {
                        window.PlexiscribeManager.setMargins(mm);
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
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.findReplace === "function") {
                        window.PlexiscribeManager.findReplace(false);
                    }
                    break;
                case "replace":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.findReplace === "function") {
                        window.PlexiscribeManager.findReplace(true);
                    }
                    break;
                case "format-painter":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.formatPainter === "function") {
                        window.PlexiscribeManager.formatPainter();
                    }
                    break;
                case "clear-format":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.clearFormatting === "function") {
                        window.PlexiscribeManager.clearFormatting();
                    }
                    break;
                case "page-number":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.insertPageNumber === "function") {
                        window.PlexiscribeManager.insertPageNumber();
                    }
                    break;
                case "unlink":
                    unlinkSelection();
                    break;
                case "insert-date-time":
                    openDateTimePopover(el);
                    break;
                case "insert-footnote":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.insertNote === "function") {
                        window.PlexiscribeManager.insertNote("footnote");
                    }
                    break;
                case "insert-endnote":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.insertNote === "function") {
                        window.PlexiscribeManager.insertNote("endnote");
                    }
                    break;
                case "next-note":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.nextNote === "function") {
                        window.PlexiscribeManager.nextNote();
                    }
                    break;
                case "prev-note":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.prevNote === "function") {
                        window.PlexiscribeManager.prevNote();
                    }
                    break;
                case "show-notes":
                    if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.showNotes === "function") {
                        window.PlexiscribeManager.showNotes();
                    }
                    break;
            }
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
            if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.setPageSize === "function") {
                window.PlexiscribeManager.setPageSize(sel.value);
            }
        });
    });
    container.querySelectorAll('[data-action="case-change"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.changeCase === "function") {
                window.PlexiscribeManager.changeCase(sel.value);
            }
            sel.value = "sentence";
        });
    });
    container.querySelectorAll('[data-action="line-spacing"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            if (typeof window.PlexiscribeManager === "object" && typeof window.PlexiscribeManager.setLineSpacing === "function") {
                window.PlexiscribeManager.setLineSpacing(sel.value);
            }
        });
    });
}

export {
    buildHomeTab,
    buildInsertTab,
    buildLayoutTab,
    buildReviewTab,
    buildReferencesTab,
    wireRibbonActions,
};