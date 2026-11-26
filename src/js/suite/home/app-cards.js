/**
 * Suite home app cards.
 *
 * Cards are real buttons with a description, a capability hint, and an explicit
 * keyboard activation path. The renderer is callback-driven and knows nothing
 * about the launcher shell, which keeps the home polish testable in isolation.
 */

import { suiteAppCardViewModels } from '../registry/app-cards.js';

function el(tag, className = '', text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
}

function icon(name, className = '') {
    const safe = /^[a-z0-9-]+$/.test(String(name || 'squares-four')) ? String(name) : 'squares-four';
    const node = el('i', `ph ph-${safe}${className ? ` ${className}` : ''}`);
    node.setAttribute('aria-hidden', 'true');
    return node;
}

/**
 * Render one suite app card.
 * @param {Object} viewModel from buildAppCardViewModel.
 * @param {{onActivate?: (id: string, vm: Object) => void}} [handlers]
 * @returns {HTMLElement}
 */
export function renderSuiteAppCard(viewModel, { onActivate } = {}) {
    const card = el('button', 'plexisuite-app-card');
    card.type = 'button';
    card.dataset.appId = viewModel.id;
    card.classList.add(`suite-app-${/^[a-z0-9-]+$/.test(viewModel.color) ? viewModel.color : 'default'}`);
    card.setAttribute('aria-label', `Open ${viewModel.label}: ${viewModel.description}`);

    if (!viewModel.enabled) {
        card.classList.add('is-unavailable');
        card.disabled = true;
        card.setAttribute('aria-disabled', 'true');
    }

    const iconWrap = el('span', 'plexisuite-app-icon');
    iconWrap.appendChild(icon(viewModel.icon));
    card.appendChild(iconWrap);

    const copy = el('span', 'plexisuite-app-copy');
    copy.append(
        el('strong', 'plexisuite-app-label', viewModel.label),
        el('span', 'plexisuite-app-description', viewModel.description),
    );
    const hint = el('span', 'plexisuite-app-capability-hint', viewModel.capabilityHint);
    hint.dataset.capabilityHint = '';
    copy.appendChild(hint);
    card.appendChild(copy);

    const activation = el('kbd', 'plexisuite-app-keyboard-hint', 'Enter / Space');
    card.appendChild(activation);

    if (viewModel.enabled && typeof onActivate === 'function') {
        card.addEventListener('click', () => onActivate(viewModel.id, viewModel));
        // Native buttons already fire click on Enter/Space, but an explicit
        // handler (with preventDefault) keeps activation identical when the
        // grid is used in a non-button host or under a test DOM.
        card.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            onActivate(viewModel.id, viewModel);
        });
    }
    return card;
}

/**
 * Render the whole suite app grid from catalog data and capability flags.
 * @param {Object} [options]
 * @param {Object[]} [options.apps]
 * @param {Record<string, boolean>} [options.capabilities]
 * @param {(id: string, vm: Object) => void} [options.onActivate]
 * @returns {HTMLElement}
 */
export function renderSuiteAppGrid({ apps, capabilities = {}, onActivate } = {}) {
    const grid = el('div', 'plexisuite-app-grid');
    grid.setAttribute('role', 'list');
    for (const viewModel of suiteAppCardViewModels(apps, capabilities)) {
        const card = renderSuiteAppCard(viewModel, { onActivate });
        card.setAttribute('role', 'listitem');
        grid.appendChild(card);
    }
    return grid;
}
