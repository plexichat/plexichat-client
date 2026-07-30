import { FONTS, PARAGRAPH_STYLES, PAGE_SIZES } from './styles.js';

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

function buildHomeTab(container, editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel active",
        dataset: { panel: "home" },
    });

    var clipboardChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "undo" }, title: "Undo", innerHTML: '<i class="ph ph-arrow-counter-clockwise"></i><span>Undo</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "redo" }, title: "Redo", innerHTML: '<i class="ph ph-arrow-clockwise"></i><span>Redo</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "paste" }, title: "Paste", innerHTML: '<i class="ph ph-clipboard"></i><span>Paste</span>' }),
    ];
    panel.appendChild(getGroup("Clipboard", clipboardChildren));

    var fontChildren = [
        buildFontPicker(),
        buildFontSizePicker(),
    ].concat(buildFormattingButtons()).concat([
        createElement("input", { type: "color", className: "ribbon-color", dataset: { action: "textcolor" }, title: "Text Color", value: "#e6e6e6" }),
        createElement("input", { type: "color", className: "ribbon-color", dataset: { action: "highlight" }, title: "Highlight", value: "#fef08a" }),
    ]);
    panel.appendChild(getGroup("Font", fontChildren));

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
    ];
    panel.appendChild(getGroup("Paragraph", alignmentChildren));

    container.appendChild(panel);
    return panel;
}

function buildInsertTab(container, editor) {
    var panel = createElement("div", {
        className: "plexiscribe-ribbon-panel",
        dataset: { panel: "insert" },
    });

    var elementsChildren = [
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-table" }, title: "Table", innerHTML: '<i class="ph ph-table"></i><span>Table</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-image" }, title: "Image", innerHTML: '<i class="ph ph-image"></i><span>Image</span>' }),
        createElement("button", { className: "ribbon-btn", dataset: { action: "insert-link" }, title: "Link", innerHTML: '<i class="ph ph-link"></i><span>Link</span>' }),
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

    container.appendChild(panel);
    return panel;
}

function buildLayoutTab(container, editor) {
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

function buildReviewTab(container, editor) {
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
        createElement("button", { className: "ribbon-btn", dataset: { action: "track-changes" }, title: "Track Changes", innerHTML: '<i class="ph ph-pencil-line"></i><span>Track Changes</span>' }),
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

function wireRibbonActions() {
    var container = document.querySelector(".plexiscribe-ribbon");
    if (!container) return;

    container.querySelectorAll("[data-action]").forEach(function (el) {
        el.addEventListener("click", function (e) {
            var action = el.dataset.action;
            switch (action) {
                case "undo":
                    document.execCommand("undo");
                    break;
                case "redo":
                    document.execCommand("redo");
                    break;
                case "bold":
                    document.execCommand("bold");
                    break;
                case "italic":
                    document.execCommand("italic");
                    break;
                case "underline":
                    document.execCommand("underline");
                    break;
                case "strikethrough":
                    document.execCommand("strikeThrough");
                    break;
                case "superscript":
                    document.execCommand("superscript");
                    break;
                case "subscript":
                    document.execCommand("subscript");
                    break;
                case "align-left":
                    document.execCommand("justifyLeft");
                    break;
                case "align-center":
                    document.execCommand("justifyCenter");
                    break;
                case "align-right":
                    document.execCommand("justifyRight");
                    break;
                case "align-justify":
                    document.execCommand("justifyFull");
                    break;
                case "bullet-list":
                    document.execCommand("insertUnorderedList");
                    break;
                case "numbered-list":
                    document.execCommand("insertOrderedList");
                    break;
                case "indent":
                    document.execCommand("indent");
                    break;
                case "outdent":
                    document.execCommand("outdent");
                    break;
                case "insert-hr":
                    document.execCommand("insertHorizontalRule");
                    break;
                case "insert-code":
                    document.execCommand("formatBlock", false, "pre");
                    break;
                case "insert-quote":
                    document.execCommand("formatBlock", false, "blockquote");
                    break;
case "insert-link": {
                     var url = prompt("Enter URL:");
                     if (url) {
                         var trimmedUrl = url.trim();
                         if (/^https?:\/\//i.test(trimmedUrl) || /^\//i.test(trimmedUrl) || /^mailto:/i.test(trimmedUrl)) {
                             document.execCommand("createLink", false, trimmedUrl);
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
                             document.execCommand("insertHTML", false, '<img src="' + escapeHtml(safeUrl) + '" alt=""/>');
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
                        document.execCommand("insertHTML", false, tableHtml);
                    }
                    break;
                }
                case "insert-page-break":
                    document.execCommand("insertHTML", false, '<div style="page-break-before: always; margin: 0; padding: 0;"></div>');
                    break;
                case "insert-equation":
                    document.execCommand("insertHTML", false, '<span style="font-style: italic; font-family: serif;">Equation</span>');
                    break;
                case "insert-special-char":
                    document.execCommand("insertHTML", false, "&para;");
                    break;
                case "insert-comment":
                case "add-comment":
                    document.execCommand("insertHTML", false, '<span style="background: rgba(99,102,241,0.2); border-bottom: 2px solid #6366f1; padding: 0 2px;" contenteditable="false">[Comment]</span>&nbsp;');
                    break;
                case "textcolor":
                    document.execCommand("foreColor", false, el.value);
                    break;
                case "highlight":
                    document.execCommand("hiliteColor", false, el.value);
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
                case "word-count":
                    if (typeof window.showToast === "function") {
                        window.showToast("Word count feature.", "info");
                    }
                    break;
                case "spell-check":
                    if (typeof window.showToast === "function") {
                        window.showToast("Spell check toggle.", "info");
                    }
                    break;
                case "track-changes":
                    if (typeof window.showToast === "function") {
                        window.showToast("Track changes not yet implemented.", "info");
                    }
                    break;
                case "thesaurus":
                    if (typeof window.showToast === "function") {
                        window.showToast("Thesaurus not yet implemented.", "info");
                    }
                    break;
                case "portrait":
                case "landscape":
                    if (typeof window.showToast === "function") {
                        window.showToast("Page orientation: " + action, "info");
                    }
                    break;
                case "page-size":
                    break;
                case "paste":
                    break;
            }
        });
    });

    container.querySelectorAll('[data-action="font"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            document.execCommand("fontName", false, sel.value);
        });
    });
    container.querySelectorAll('[data-action="fontsize"]').forEach(function (sel) {
        sel.addEventListener("change", function () {
            document.execCommand("fontSize", false, sel.value);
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
            else if (sel.value === "Bullet List" || sel.value === "List Item") tag = "ul";
            else if (sel.value === "Numbered List") tag = "ol";
            document.execCommand("formatBlock", false, tag);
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
            var pageIdx = sel.selectedIndex;
            var sizes = PAGE_SIZES;
            if (pageIdx >= 0 && pageIdx < sizes.length) {
                var size = sizes[pageIdx];
                var editor = document.querySelector(".plexiscribe-editor");
                if (editor) {
                    editor.style.maxWidth = size.width + "mm";
                    editor.style.minHeight = size.height + "mm";
                }
            }
        });
    });
}

export {
    buildHomeTab,
    buildInsertTab,
    buildLayoutTab,
    buildReviewTab,
    wireRibbonActions,
};