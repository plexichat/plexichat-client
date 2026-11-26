/**
 * Pure footnotes/endnotes logic for PlexiScribe.
 *
 * A note is modelled as an inline ``note`` mark attached to the reference
 * number character(s) in a block's text. The mark value carries the note's
 * type, stable id, body text, and (display) number, so a note survives the
 * block-model save/reload round-trip without any separate note blocks. The
 * footnotes/endnotes section shown at the bottom of the editor is a derived
 * view built from these marks.
 *
 * Dependency-light so it can be unit-tested in isolation (node --test): the
 * only import is the pure, canonical sanitizer from ui/sanitize.js — no
 * window-global coupling.
 *
 * The derived notes section (buildNotesSectionHtml) and inline references
 * (buildNoteReferenceHtml) are rebuilt on every note edit pass even when the
 * note list has not changed. Every derivation here is pure, so the repeated
 * escaping/HTML assembly is memoized in bounded LRU caches. Only already-
 * escaped values are cached: the attribute escaper and the canonical HTML
 * escaper still run on every miss, so memoization never bypasses an XSS
 * guard. Keys include every input (for the section, every field of every
 * note in document order), so an edit can never return stale markup.
 */

import { escapeHtml } from "../ui/sanitize.js";

export const NOTE_TYPES = ["footnote", "endnote"];
export const NOTE_REF_CLASS = "plexiscribe-note-ref";

let _noteSeq = 0;

/**
 * Bounded memoization shared by the per-note render derivations. A fixed entry
 * cap keeps a hostile document from growing memory without limit, while
 * evicting least-recently-used entries lets the small set of hot notes keep
 * hitting.
 */
export const NOTE_RENDER_CACHE_CAP = 256;
export const noteAttrCache = new Map();
export const noteBodyCache = new Map();
export const noteRefHtmlCache = new Map();
export const notesSectionHtmlCache = new Map();

/** Diagnostics: how many derivations actually ran (i.e. cache misses). */
export const noteRenderComputes = { count: 0 };

function _memoDerive(cache, key, compute) {
    if (cache.has(key)) {
        const value = cache.get(key);
        // Refresh recency without changing the (immutable) cached value.
        cache.delete(key);
        cache.set(key, value);
        return value;
    }
    noteRenderComputes.count += 1;
    const value = compute();
    if (cache.size >= NOTE_RENDER_CACHE_CAP) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, value);
    return value;
}

/** Collision-free key from every input part (length-prefixed encoding). */
function _renderKey(...parts) {
    return parts
        .map(function (part) { return String(part == null ? "" : part); })
        .map(function (part) { return part.length + ":" + part; })
        .join("|");
}

function escapeAttr(text) {
    const key = String(text == null ? "" : text);
    return _memoDerive(noteAttrCache, key, function () {
        // The full escape chain still runs on every miss: hostile values are
        // escaped exactly as before the memo was added, never served raw.
        return key
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/\r/g, "")
            .replace(/\n/g, "&#10;");
    });
}

/**
 * Generate a stable, attribute-selector-safe note id (alphanumeric + hyphens
 * only, so it can be interpolated into a ``[data-note-id="..."]`` selector).
 */
export function generateNoteId() {
    _noteSeq += 1;
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return "note-" + crypto.randomUUID().replace(/[^a-z0-9-]/gi, "").slice(0, 12);
    }
    return (
        "note-" +
        Date.now().toString(36) +
        "-" +
        _noteSeq.toString(36) +
        "-" +
        Math.random().toString(36).slice(2, 6)
    );
}

/**
 * Validate and clamp an arbitrary note mark value into the canonical shape.
 * Returns null when the value is unusable (no id).
 */
export function sanitizeNoteValue(value) {
    if (!value || typeof value !== "object") return null;
    const type = value.type === "endnote" ? "endnote" : "footnote";
    const id = typeof value.id === "string" ? value.id.slice(0, 128) : "";
    if (!id) return null;
    const text = typeof value.text === "string" ? value.text.slice(0, 10000) : "";
    const parsed = Number(value.number);
    const number = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
    return { type, id, text, number };
}

export function isNoteMark(mark) {
    return !!mark && mark.key === "note" && !!mark.value && typeof mark.value === "object";
}

export function makeNoteMark(type, id, text, start, end, number) {
    const t = type === "endnote" ? "endnote" : "footnote";
    const parsed = Number(number);
    const n = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
    return {
        start: Math.floor(Number(start) || 0),
        end: Math.floor(Number(end) || 0),
        key: "note",
        value: {
            type: t,
            id: String(id == null ? "" : id).slice(0, 128),
            text: String(text == null ? "" : text).slice(0, 10000),
            number: n,
        },
    };
}

/**
 * Build the inline reference marker (a non-editable superscript) for a note.
 */
export function buildNoteReferenceHtml(type, id, number, text) {
    const t = type === "endnote" ? "endnote" : "footnote";
    const num = String(number == null ? "" : number);
    const noteId = String(id == null ? "" : id);
    const noteText = String(text == null ? "" : text);
    // The key carries all four inputs (after the same normalization the
    // renderer applies), so no two distinct references can share an entry.
    return _memoDerive(noteRefHtmlCache, _renderKey(t, noteId, num, noteText), function () {
        return (
            '<sup class="' + NOTE_REF_CLASS + '" contenteditable="false" ' +
            'data-note-type="' + escapeAttr(t) + '" ' +
            'data-note-id="' + escapeAttr(noteId) + '" ' +
            'data-note-number="' + escapeAttr(num) + '" ' +
            'data-note-text="' + escapeAttr(noteText) + '">' +
            escapeHtml(num) + "</sup>"
        );
    });
}

/**
 * Collect every note in a block list, in document order.
 * @returns {Array<{type:string,id:string,text:string,number:number,blockIndex:number,blockId:string,start:number,end:number}>}
 */
export function collectNotes(blocks) {
    const notes = [];
    (blocks || []).forEach(function (block, blockIndex) {
        (block && block.marks ? block.marks : []).forEach(function (m) {
            const value = isNoteMark(m) ? sanitizeNoteValue(m.value) : null;
            if (!value) return;
            notes.push({
                type: value.type,
                id: value.id,
                text: value.text,
                number: value.number,
                blockIndex,
                blockId: block.id,
                start: m.start,
                end: m.end,
            });
        });
    });
    notes.sort(function (a, b) {
        return a.blockIndex - b.blockIndex || a.start - b.start;
    });
    return notes;
}

/** The next note number for a given type (max existing + 1, or 1). */
export function nextNoteNumber(blocks, type) {
    const t = type === "endnote" ? "endnote" : "footnote";
    let max = 0;
    collectNotes(blocks).forEach(function (n) {
        if (n.type === t && n.number > max) max = n.number;
    });
    return max + 1;
}

/**
 * Map an old content position through a set of note-range replacements (each
 * reference range is replaced by the new number's digits). ``refs`` must be
 * sorted by ``oldStart`` ascending.
 */
function mapBoundary(p, refs) {
    let out = p;
    for (const r of refs) {
        if (p <= r.start) break;
        const newLen = String(r.number).length;
        const oldLen = r.end - r.start;
        if (p < r.end) {
            // Inside a replaced range: collapse to the (already adjusted) start.
            return mapBoundary(r.start, refs);
        }
        out += newLen - oldLen;
    }
    return out;
}

/**
 * Renumber every footnote and endnote independently in document order,
 * rewriting both the reference digits in each block's text and the note
 * marks' ranges/numbers so multi-digit numbers (9 -> 10) stay correct.
 * Non-note marks are remapped through the digit-length changes so they keep
 * pointing at the same text. Returns a new block list (input is not mutated).
 */
export function renumberNotes(blocks) {
    const src = (blocks || []).map(function (block) {
        return {
            id: block.id,
            type: block.type,
            content: block.content == null ? "" : String(block.content),
            styles: block.styles ? Object.assign({}, block.styles) : {},
            marks: (block.marks || []).map(function (m) {
                return {
                    start: m.start,
                    end: m.end,
                    key: m.key,
                    value: m.value && typeof m.value === "object" ? Object.assign({}, m.value) : m.value,
                };
            }),
        };
    });

    // Gather note references in document order.
    const refs = [];
    src.forEach(function (block, blockIndex) {
        block.marks.forEach(function (m) {
            if (!isNoteMark(m)) return;
            const value = sanitizeNoteValue(m.value);
            if (!value) return;
            refs.push({
                blockIndex,
                start: m.start,
                end: m.end,
                type: value.type,
                id: value.id,
                text: value.text,
            });
        });
    });
    refs.sort(function (a, b) {
        return a.blockIndex - b.blockIndex || a.start - b.start;
    });

    // Assign fresh numbers per type.
    const counters = { footnote: 0, endnote: 0 };
    refs.forEach(function (r) {
        if (counters[r.type] == null) r.type = "footnote";
        counters[r.type] += 1;
        r.number = counters[r.type];
    });

    const byBlock = {};
    refs.forEach(function (r) {
        (byBlock[r.blockIndex] = byBlock[r.blockIndex] || []).push(r);
    });

    src.forEach(function (block, blockIndex) {
        const list = (byBlock[blockIndex] || []).sort(function (a, b) {
            return a.start - b.start;
        });
        if (!list.length) return;

        const noteById = new Map();
        list.forEach(function (r) {
            noteById.set(r.id, r);
        });

        // Rebuild content, replacing each reference range with its new number.
        let content = "";
        let cursor = 0;
        list.forEach(function (r) {
            content += block.content.slice(cursor, r.start);
            content += String(r.number);
            cursor = r.end;
        });
        content += block.content.slice(cursor);
        block.content = content;

        // Remap every mark through the length changes.
        const newMarks = [];
        block.marks.forEach(function (m) {
            if (isNoteMark(m)) {
                const r = noteById.get(m.value && m.value.id);
                if (!r) return; // unusable note (no id): drop it
                const value = sanitizeNoteValue(m.value);
                const newStart = mapBoundary(r.start, list);
                const newEnd = newStart + String(r.number).length;
                newMarks.push({
                    start: newStart,
                    end: newEnd,
                    key: "note",
                    value: Object.assign({}, value, { number: r.number }),
                });
                return;
            }
            const s = mapBoundary(m.start, list);
            const e = mapBoundary(m.end, list);
            if (e > s) {
                newMarks.push(Object.assign({}, m, { start: s, end: e }));
            }
        });
        block.marks = newMarks;
    });

    return src;
}

/**
 * Build the derived footnotes/endnotes section HTML.
 * @param {Array<{type:string,id:string,number:number,text:string}>} notes
 */
export function buildNotesSectionHtml(notes) {
    const list = notes || [];
    // Every field the renderer reads is part of the key, in document order,
    // so adding/removing/editing/reordering a note always misses and rebuilds
    // fresh markup instead of returning a stale section.
    const key = JSON.stringify(list.map(function (n) {
        return [n && n.type, n && n.id, n && n.number, n && n.text];
    }));
    return _memoDerive(notesSectionHtmlCache, key, function () {
        const footnotes = list.filter(function (n) {
            return (n && n.type) !== "endnote";
        });
        const endnotes = list.filter(function (n) {
            return n && n.type === "endnote";
        });
        const parts = [];
        if (footnotes.length) parts.push(buildNotesGroupHtml("footnote", "Footnotes", footnotes));
        if (endnotes.length) parts.push(buildNotesGroupHtml("endnote", "Endnotes", endnotes));
        return parts.join("");
    });
}

function noteBodyHtml(text) {
    const key = String(text == null ? "" : text);
    return _memoDerive(noteBodyCache, key, function () {
        // Canonical escaping still runs on every miss; only its result is
        // reused, so hostile note bodies stay inert on hits and misses alike.
        return escapeHtml(key).replace(/\n/g, "<br>");
    });
}

function buildNotesGroupHtml(type, label, notes) {
    let items = "";
    notes.forEach(function (n) {
        const num = Number(n && n.number);
        items +=
            '<div class="plexiscribe-note-item" data-note-id="' + escapeAttr(n && n.id) + '" data-note-type="' + type + '">' +
            '<span class="plexiscribe-note-item-number">' + (Number.isFinite(num) ? num : "") + ".</span>" +
            '<span class="plexiscribe-note-item-body" contenteditable="true">' + noteBodyHtml(n && n.text) + "</span>" +
            '<button type="button" class="plexiscribe-note-jump" title="Go to reference" aria-label="Go to reference">\u21a9</button>' +
            '<button type="button" class="plexiscribe-note-delete" title="Delete note" aria-label="Delete note">\u00d7</button>' +
            "</div>";
    });
    return (
        '<div class="plexiscribe-notes-group" data-note-type="' + type + '">' +
        '<div class="plexiscribe-notes-heading">' + escapeHtml(label) + "</div>" +
        '<div class="plexiscribe-notes-list">' + items + "</div>" +
        "</div>"
    );
}
