/**
 * PlexiBoard home controller.
 *
 * The individual home pieces (search, board sections, templates, capability
 * gate) already exist as small view helpers. This module composes them into a
 * single pure view model and a single rendered surface, so the home always
 * agrees with itself: a locked capability disables both the "New board" action
 * and the template gallery, and the current search/ownership filters feed the
 * board sections and the result count together.
 */

import { BOARD_TEMPLATES, renderTemplateSection } from './templates.js';
import { boardCreateGate, renderNewBoardAction } from './capability.js';
import { filterBoards, renderBoardSearch, renderBoardSearchStatus } from './search.js';
import { el, icon } from './dom.js';
import { groupBoards, hasAnyBoards, renderBoardEmptyState, renderBoardSection } from './boards.js';

/**
 * Build the complete home view model from raw inputs.
 * @param {Object} [options]
 * @returns {{sections:Object, gate:Object, templates:Object[], canCreate:boolean,
 *   selectedTemplate:string|null, search:string, ownership:string, resultCount:number}}
 */
export function createBoardHomeModel({
    boards = [],
    app = null,
    capabilityFlags = {},
    currentUserId = null,
    search = '',
    ownership = 'all',
    selectedTemplate = null,
} = {}) {
    const gate = boardCreateGate(app, capabilityFlags);
    const visible = filterBoards(boards, { search, ownership, currentUserId });
    const sections = groupBoards(visible);
    const templates = BOARD_TEMPLATES.map((template) => ({
        ...template,
        disabled: !gate.allowed,
    }));
    const chosen = templates.some((template) => template.id === selectedTemplate && !template.disabled)
        ? selectedTemplate
        : null;
    return {
        // Keep the original inputs so pure reducers can recompute without the
        // caller having to thread the raw board/app data through every change.
        source: { boards, app, capabilityFlags, currentUserId },
        sections,
        gate,
        templates,
        canCreate: gate.allowed,
        selectedTemplate: chosen,
        search: String(search || ''),
        ownership,
        resultCount: visible.length,
    };
}

/** Pure reducer: update the free-text search and recompute derived state. */
export function withHomeSearch(state, search, inputs = {}) {
    return createBoardHomeModel({ ...inputs, ...(state?.source || {}), search });
}

/** Pure reducer: update the ownership filter and recompute derived state. */
export function withHomeOwnership(state, ownership, inputs = {}) {
    return createBoardHomeModel({ ...inputs, ...(state?.source || {}), ownership });
}

/** Pure reducer: choose a template (no-op while creation is locked). */
export function withSelectedTemplate(state, templateId) {
    const template = state.templates.find((item) => item.id === templateId);
    if (!template || template.disabled) return { ...state, selectedTemplate: null };
    return { ...state, selectedTemplate: template.id };
}

/**
 * Render the three board sections plus the empty state for a home model.
 * @returns {HTMLElement}
 */
export function renderHomeSections(model, { onOpen, onTogglePin, onCreate } = {}) {
    if (!hasAnyBoards(model.sections)) {
        return renderBoardEmptyState({ canCreate: model.canCreate, onCreate });
    }
    const body = el('div', 'plexiboard-home-body');
    body.append(
        renderBoardSection({ id: 'recent', label: 'Recent boards', icon: 'clock-counter-clockwise', boards: model.sections.recent || [], emptyLabel: 'No recent boards.', onOpen, onTogglePin }),
        renderBoardSection({ id: 'pinned', label: 'Pinned boards', icon: 'push-pin', boards: model.sections.pinned || [], emptyLabel: 'Pin a board to keep it here.', onOpen, onTogglePin }),
        renderBoardSection({ id: 'shared', label: 'Shared with me', icon: 'users-three', boards: model.sections.shared || [], emptyLabel: 'Boards shared with you will appear here.', onOpen, onTogglePin }),
    );
    return body;
}

/**
 * Render the full home surface from a model. Handlers are optional so the
 * surface can be rendered read-only for capability-gated or offline states.
 *
 * @param {Object} model
 * @param {{onSearch?:Function, onOwnership?:Function, onCreate?:Function,
 *   onTemplate?:Function, onOpen?:Function, onTogglePin?:Function}} [handlers]
 * @returns {HTMLElement}
 */
export function renderBoardHomeSurface(model, handlers = {}) {
    const root = el('div', 'plexiboard-home');
    root.dataset.app = 'plexiboard';
    root.dataset.capability = model.gate.state;

    const heading = el('div', 'plexiboard-home-heading');
    heading.append(icon('chalkboard', 'plexiboard-home-icon'));
    const copy = el('div', 'plexiboard-home-copy');
    copy.append(el('h2', '', 'PlexiBoard'), el('p', '', 'Find a board or start something new.'));
    heading.appendChild(copy);
    root.appendChild(heading);

    root.appendChild(renderBoardSearch({
        search: model.search,
        ownership: model.ownership,
        onSearch: handlers.onSearch,
        onOwnership: handlers.onOwnership,
    }));

    const actions = el('div', 'plexiboard-home-actions');
    actions.appendChild(renderNewBoardAction({
        allowed: model.canCreate,
        reason: model.gate.reason,
        onCreate: handlers.onCreate,
    }));
    actions.appendChild(renderBoardSearchStatus(model.resultCount));
    root.appendChild(actions);

    root.appendChild(renderHomeSections(model, handlers));
    root.appendChild(renderTemplateSection({
        templates: model.templates,
        active: model.selectedTemplate,
        disabled: !model.canCreate,
        onChoose: (template) => {
            if (typeof handlers.onTemplate === 'function') handlers.onTemplate(template);
        },
    }));
    return root;
}
