// Popovers used by the ribbon: symbols, equations, proofing, thesaurus,
// table of contents, mail merge, header/footer and date-time.

import { replaceSelectionHtml, replaceSelectionText } from '../format.js';
import { EQUATION_SECTIONS, renderEquation } from '../equations.js';
import { SYMBOL_CATEGORIES, escapeForHtml } from '../symbols.js';
import { spellcheckText, suggest } from '../spellcheck.js';
import { findSynonyms } from '../thesaurus.js';
import { buildTocHtml } from '../toc.js';
import { enablePickerNavigation, focusFirstItem } from '../picker-navigation.js';
import { parseCsv, parseJson, extractFields, mergeAll, missingFields } from '../merge.js';

var _popoverEl = null;
var _ignoredWords = {};

/**
 * Edge-aware vertical placement for the fixed ribbon popovers.
 *
 * `showPopover` used to always position the popover at `anchor.bottom + gap`.
 * When a ribbon button sat near the bottom of the viewport, that put most of
 * the popover (capped at 60vh by CSS) below the fold, leaving its bottom
 * controls unreachable. Keep the "open below" look when it fits, flip above
 * the anchor when that has room, and otherwise clamp the box fully inside the
 * viewport. Pure scalar helper so the geometry is testable without a DOM.
 *
 * @param {number} belowTop - Preferred top (anchor bottom + gap).
 * @param {number} anchorTop - Anchor's top viewport coordinate.
 * @param {number} height - Measured popover height.
 * @param {number} viewportHeight - Available viewport height.
 * @param {number} [gap=6] - Gap kept between anchor and popover when flipped.
 * @param {number} [margin=8] - Minimum viewport inset.
 * @returns {number} Flipped/clamped top coordinate.
 */
export function positionPopoverTop(belowTop, anchorTop, height, viewportHeight, gap = 6, margin = 8) {
    const inset = Math.max(0, Number(margin) || 0);
    const h = Math.max(0, Number(height) || 0);
    const vh = Math.max(0, Number(viewportHeight) || 0);
    const preferred = Number(belowTop);
    const top = Number(anchorTop);
    const maxTop = Math.max(inset, vh - h - inset);

    // Prefer below the anchor; only flip when it does not fit and there is
    // enough room above. Otherwise keep the design and clamp into view.
    const fitsBelow = Number.isFinite(preferred) && preferred + h <= vh - inset;
    if (!fitsBelow && Number.isFinite(top)) {
        const aboveTop = top - h - Math.max(0, Number(gap) || 0);
        if (aboveTop >= inset) return Math.min(aboveTop, maxTop);
    }
    if (!Number.isFinite(preferred)) return inset;
    return Math.min(Math.max(preferred, inset), maxTop);
}

export function closePopover() {
    if (_popoverEl) {
        var pop = _popoverEl;
        // Remember the opener, then drop the reference so a closed popover
        // keeps no stale state that could leak into a later (or other-account)
        // session.
        var previous = pop._previouslyFocused || null;
        pop._previouslyFocused = null;
        if (pop._cleanup) pop._cleanup();
        if (pop.parentNode) pop.parentNode.removeChild(pop);
        // The ribbon trigger is a popup control. Reset its expanded state on
        // every close path so assistive tech never announces an open popover
        // after Escape, an outside click, a selection, or another trigger took
        // over. Keep no reference to a dismissed trigger.
        var trigger = pop._trigger || null;
        pop._trigger = null;
        if (trigger && typeof trigger.setAttribute === "function") {
            trigger.setAttribute("aria-expanded", "false");
            // The popover node is removed on close (not hidden), so drop
            // aria-controls rather than leaving a stale reference to a
            // missing id (the artifacts/whiteboard menu pattern).
            if (typeof trigger.removeAttribute === "function") {
                trigger.removeAttribute("aria-controls");
            }
        }
        // Escape / outside-click dismissal used to leave focus on the removed
        // popover node (i.e. <body>), so keyboard users lost their place. Put
        // focus back on whichever control opened the popover, if it is still
        // in the document.
        var stillInDoc = typeof document.contains === "function"
            ? document.contains(previous)
            : true;
        if (previous && typeof previous.focus === "function" && stillInDoc) {
            previous.focus();
        }
    }
    _popoverEl = null;
}

/**
 * First focusable control inside a popover, in DOM order. A popover is mounted
 * at the end of <body>, far from its ribbon trigger, so when an opener does not
 * focus one of its own controls a keyboard user would have to Tab through the
 * rest of the page to reach it. Pure scalar/attribute helper: returns the
 * first focusable element, or null when there is none.
 *
 * @param {Element} container
 * @returns {HTMLElement|null}
 */
function firstFocusableControl(container) {
    if (!container || typeof container.querySelectorAll !== "function") return null;
    var candidates = container.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), ' +
        'select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    for (var i = 0; i < candidates.length; i += 1) {
        var el = candidates[i];
        if (el && typeof el.focus === "function") return el;
    }
    return null;
}

export function showPopover(anchor, contentNode) {
    closePopover();
    var pop = document.createElement("div");
    // Only one ribbon popover exists at a time (closePopover runs first
    // below/above), so a stable id is safe to name from the trigger.
    pop.id = "plexiscribe-popover";
    pop.className = "plexiscribe-popover";
    pop.setAttribute("role", "dialog");
    pop.appendChild(contentNode);
    // A dialog role must expose an accessible name. Prefer the popover's own
    // visible heading (every panel except the symbol palette renders one);
    // pickers without a single heading fall back to the trigger's accessible
    // name so the dialog is never announced as an unnamed dialog.
    var heading = contentNode && typeof contentNode.querySelector === "function"
        ? contentNode.querySelector(".plexiscribe-popover-title")
        : null;
    var headingText = heading ? (heading.textContent || "").trim() : "";
    if (heading && headingText) {
        // Only one ribbon popover exists at a time (closePopover runs first),
        // so a stable id is safe and stays valid while it is open.
        if (!heading.id) heading.id = "plexiscribe-popover-title";
        pop.setAttribute("aria-labelledby", heading.id);
    } else {
        var triggerLabel = "";
        if (anchor && typeof anchor.getAttribute === "function") {
            triggerLabel = (anchor.getAttribute("aria-label") || anchor.getAttribute("title") || "").trim();
        }
        if (!triggerLabel && anchor && typeof anchor.textContent === "string") {
            triggerLabel = anchor.textContent.trim();
        }
        pop.setAttribute("aria-label", triggerLabel || "PlexiScribe popover");
    }
    // The ribbon button that opened this popup must expose both the popup
    // role and its live open state, and name the whole popover it controls.
    // showPopover() is the single open path; closePopover() is the single
    // close path, so this stays in sync for every popover (symbol, equation,
    // thesaurus, mail merge, date/time). closePopover removes aria-controls
    // because the popover node is removed on close, not hidden.
    if (anchor && typeof anchor.setAttribute === "function") {
        anchor.setAttribute("aria-haspopup", "dialog");
        anchor.setAttribute("aria-controls", pop.id);
        anchor.setAttribute("aria-expanded", "true");
    }
    pop._trigger = anchor && typeof anchor.setAttribute === "function" ? anchor : null;
    // Record the opener before the popover's own controls take focus (several
    // open* helpers focus an input via a deferred timer). Fall back to the
    // anchor when the opening click did not focus the trigger.
    var opener = typeof document.activeElement !== "undefined" ? document.activeElement : null;
    if (!opener || opener === document.body || opener === document.documentElement ||
        typeof opener.focus !== "function") {
        opener = anchor && typeof anchor.focus === "function" ? anchor : null;
    }
    pop._previouslyFocused = opener;
    document.body.appendChild(pop);

    // The popover sits at the very end of <body>, far from its ribbon trigger
    // in tab order. Pickers and field popovers focus their own first control,
    // but the spell-check, mail-merge and date/time popovers did not: opening
    // one by keyboard left focus on the trigger with no way into the popover
    // short of a full Tab tour of the page. Land focus on the first control.
    if (typeof document.activeElement === "undefined" || !pop.contains(document.activeElement)) {
        var firstControl = firstFocusableControl(pop);
        if (firstControl) firstControl.focus();
    }

    var rect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    pop.style.position = "fixed";
    var belowTop = (rect ? rect.bottom : 120) + 6;
    var anchorTop = rect ? rect.top : 114;
    pop.style.top = positionPopoverTop(
        belowTop, anchorTop, pop.offsetHeight || 0, window.innerHeight || 0,
    ) + "px";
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
    // Defer so the opening click does not immediately close it. A popover can
    // be closed before that zero-delay timer runs (a second ribbon button,
    // programmatic close, etc.). Guard the timer and cancel it on close so it
    // cannot arm listeners for a popover that is already gone -- otherwise every
    // rapid open/close leaked a `mousedown` + `keydown` pair on `document`.
    var closed = false;
    var armTimer = setTimeout(function () {
        armTimer = null;
        if (closed) return;
        document.addEventListener("mousedown", onOutsideClick);
        document.addEventListener("keydown", onEscape);
    }, 0);
    pop._cleanup = function () {
        if (closed) return;
        closed = true;
        if (armTimer !== null) { clearTimeout(armTimer); armTimer = null; }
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
    btn.setAttribute("aria-label", "Insert " + symbol);
    btn.addEventListener("click", onClick);
    return btn;
}

export function openSymbolPalette(anchor) {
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
    enablePickerNavigation(container, { selector: '.plexiscribe-symbol-btn', columns: 8 });
}

export function openEquationPopover(anchor) {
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
    input.setAttribute("aria-label", "Equation");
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
        if (e.key === "ArrowDown") {
            e.preventDefault();
            focusFirstItem(container, '.plexiscribe-symbol-btn');
        }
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
    enablePickerNavigation(container, { selector: '.plexiscribe-symbol-btn', columns: 6 });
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

export function openSpellCheckPanel(anchor, editor) {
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

export function openThesaurus(anchor) {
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
    enablePickerNavigation(list, { selector: '.plexiscribe-thesaurus-item', columns: 1 });
}

export function insertToc(editor) {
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

export function openMailMergePopover(anchor, editor) {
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
    textarea.setAttribute("aria-label", label.textContent);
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
    result.setAttribute("tabindex", "0");
    result.setAttribute("role", "region");
    result.setAttribute("aria-label", "Mail merge results");
    result.setAttribute("aria-live", "polite");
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
        // The preview appends via createTextNode (inert text), so keep literal
        // characters literal here; the apply path below uses the safe default.
        var merged = mergeAll(bodyText, rows, 3, { escapeValues: false });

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

export function openHeaderFooterDialog(anchor) {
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
        input.setAttribute("aria-label", labelText);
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
        var existing = footerInput.value;
        footerInput.value = existing ? existing + "  {PAGE}" : "{PAGE}";
        footerInput.focus();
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

export function openDateTimePopover(anchor) {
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
    var actions = document.createElement("div");
    actions.className = "plexiscribe-datetime-actions";
    container.appendChild(actions);

    formats.forEach(function (value) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ribbon-btn";
        btn.textContent = value;
        btn.addEventListener("click", function () {
            replaceSelectionText(value);
            closePopover();
        });
        actions.appendChild(btn);
    });

    showPopover(anchor, container);
}
