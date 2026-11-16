// Ribbon tab builders: one function per tab.

import { CASE_LABELS } from '../case.js';
import { PAGE_SIZES } from '../styles.js';
import {
    buildFontPicker,
    buildFontSizePicker,
    buildFormattingButtons,
    buildStylePicker,
    createElement,
    getGroup,
} from './dom.js';

export function buildHomeTab(container, _editor) {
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

export function buildInsertTab(container, _editor) {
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

export function buildLayoutTab(container, _editor) {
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
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "document-map" }, title: "Document Map", innerHTML: '<i class="ph ph-list-tree"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "zoom-in" }, title: "Zoom In", innerHTML: '<i class="ph ph-magnifying-glass-plus"></i>' }),
        createElement("button", { className: "ribbon-btn ribbon-btn-icon", dataset: { action: "zoom-out" }, title: "Zoom Out", innerHTML: '<i class="ph ph-magnifying-glass-minus"></i>' }),
        createElement("select", { className: "ribbon-select", dataset: { action: "zoom" }, title: "Zoom Level", innerHTML: zoomOptions }),
    ];
    panel.appendChild(getGroup("View", viewChildren));

    container.appendChild(panel);
    return panel;
}

export function buildReviewTab(container, _editor) {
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
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "review-changes" }, title: "Review Changes", innerHTML: '<i class="ph ph-list-checks"></i><span>Review</span>' }),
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

export function buildReferencesTab(container, _editor) {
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
