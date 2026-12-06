/**
 * PlexiBoard board templates gallery.
 *
 * Templates are pure descriptors: a label, an icon, a short description, and a
 * starter canvas payload. Choosing one delegates to the existing
 * ``window.createWhiteboard`` adapter with the template id and starter payload,
 * so the whiteboard editor stays the single source of truth for canvas content.
 */

import { el, icon } from './dom.js';

/**
 * @typedef {Object} BoardTemplate
 * @property {string} id
 * @property {string} label
 * @property {string} icon
 * @property {string} description
 * @property {string[]} hints
 * @property {{objects: Object[], columns?: string[]}} starter
 */

/** @type {BoardTemplate[]} The five templates offered on the board home. */
export const BOARD_TEMPLATES = Object.freeze([
    Object.freeze({
        id: 'workshop',
        label: 'Workshop',
        icon: 'users-three',
        description: 'Facilitation canvas with icebreakers, notes, and voting areas.',
        hints: ['Warm-up', 'Ideas', 'Vote'],
        starter: { objects: [{ type: 'frame', label: 'Warm-up' }, { type: 'frame', label: 'Ideas' }, { type: 'frame', label: 'Vote' }] },
    }),
    Object.freeze({
        id: 'kanban',
        label: 'Kanban',
        icon: 'columns-three',
        description: 'Swimlanes for To do, In progress, Review, and Done.',
        hints: ['To do', 'Doing', 'Review', 'Done'],
        starter: { columns: ['To do', 'In progress', 'Review', 'Done'], objects: [] },
    }),
    Object.freeze({
        id: 'planning',
        label: 'Planning',
        icon: 'calendar-blank',
        description: 'Roadmap and milestone planning with a timeline frame.',
        hints: ['Goals', 'Timeline', 'Milestones'],
        starter: { objects: [{ type: 'frame', label: 'This quarter' }, { type: 'frame', label: 'Next quarter' }] },
    }),
    Object.freeze({
        id: 'diagram',
        label: 'Diagram',
        icon: 'graph',
        description: 'Flowchart grid with connectors and labelled nodes.',
        hints: ['Start', 'Process', 'Decision', 'End'],
        starter: { objects: [{ type: 'shape', label: 'Start' }, { type: 'shape', label: 'Process' }, { type: 'shape', label: 'Decision' }] },
    }),
    Object.freeze({
        id: 'blank',
        label: 'Blank',
        icon: 'square',
        description: 'An empty infinite canvas — start from scratch.',
        hints: [],
        starter: { objects: [] },
    }),
]);

/** Look up a template by id. @param {string} id */
export function getBoardTemplate(id) {
    return BOARD_TEMPLATES.find((template) => template.id === id) || null;
}

/**
 * Create a board from a template via the whiteboard adapter.
 *
 * @param {string} templateId
 * @param {string} [scope] Ownership scope passed to the adapter.
 * @param {{createWhiteboard?: Function}} [deps] Injectable adapter for tests.
 * @returns {boolean} true when an adapter accepted the request.
 */
export function createBoardFromTemplate(templateId, scope = 'personal', deps = {}) {
    const template = getBoardTemplate(templateId);
    if (!template) return false;
    const create = typeof deps.createWhiteboard === 'function'
        ? deps.createWhiteboard
        : (typeof window !== 'undefined' ? window.createWhiteboard : null);
    if (typeof create !== 'function') return false;
    create(scope, { template: template.id, starter: template.starter });
    return true;
}

/**
 * Render the templates gallery. Each card is a button with a clear active
 * state (`aria-pressed` + `is-active`) and a `data-template` hook.
 *
 * @param {Object} [options]
 * @param {BoardTemplate[]} [options.templates]
 * @param {string|null} [options.active]
 * @param {(template: BoardTemplate) => void} [options.onChoose]
 * @param {boolean} [options.disabled]
 * @returns {HTMLElement}
 */
export function renderTemplateGallery({
    templates = BOARD_TEMPLATES,
    active = null,
    onChoose,
    disabled = false,
} = {}) {
    const root = el('div', 'plexiboard-templates');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Board templates');

    for (const template of templates) {
        const card = el('button', 'plexiboard-template');
        card.type = 'button';
        card.dataset.template = template.id;
        const isActive = template.id === active;
        card.classList.toggle('is-active', isActive);
        card.setAttribute('aria-pressed', String(isActive));
        card.disabled = Boolean(disabled);
        card.append(icon(template.icon, 'plexiboard-template-icon'));
        card.append(el('strong', 'plexiboard-template-label', template.label));
        card.append(el('span', 'plexiboard-template-description', template.description));
        if (template.hints?.length) {
            const hints = el('span', 'plexiboard-template-hints');
            for (const hint of template.hints) hints.appendChild(el('span', 'plexiboard-template-hint', hint));
            card.appendChild(hints);
        }
        if (!disabled && typeof onChoose === 'function') {
            card.addEventListener('click', () => onChoose(template));
        }
        root.appendChild(card);
    }
    return root;
}

/**
 * Render the gallery section heading + gallery, ready to slot into the home
 * as its `toolbar` (or below the board sections).
 * @param {Object} [options]
 */
export function renderTemplateSection(options = {}) {
    const section = el('section', 'plexiboard-template-section');
    section.setAttribute('aria-label', 'Start from a template');
    const head = el('div', 'plexiboard-template-head');
    head.append(icon('squares-four'), el('h3', '', 'Start from a template'));
    section.appendChild(head);
    section.appendChild(renderTemplateGallery(options));
    return section;
}
