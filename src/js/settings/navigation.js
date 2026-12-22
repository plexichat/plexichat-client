/**
 * Settings Module - Navigation
 * @module settings/navigation
 */
import { handleHistoryPop, unregisterHistoryDismiss } from '../ui/history-dismiss.js';

let sections = [];
let navLinks = [];
let hashNavigationBound = false;
const boundNavLinks = new WeakSet();

function activateSection(section) {
    if (!section) return false;

    const targetSection = document.getElementById(`${section}-section`);
    if (!targetSection) return false;

    const sectionChanged = !targetSection.classList.contains('active');

    navLinks.forEach((link) => {
        const isActive = link.dataset.section === section;
        link.classList.toggle('active', isActive);
        link.setAttribute('aria-selected', isActive ? 'true' : 'false');
        // Roving tabindex: only the active tab stays in the document tab order.
        link.tabIndex = isActive ? 0 : -1;
        if (isActive) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
    sections.forEach((candidate) => {
        candidate.classList.toggle('active', candidate === targetSection);
    });

    // The nav column is its own scroll container (layout/sidebar.css), but
    // activation never moved it. On a short viewport (or in the mobile
    // drawer) a deep link or a restored tab could mark a row active below the
    // fold while the column stayed at scrollTop 0 -- the selection was
    // invisible until the user scrolled by hand. Bring the active row into
    // the scrollport; `block: 'nearest'` is a no-op when it is already
    // visible, so an ordinary click on a visible tab does not move anything.
    const activeLink = navLinks.find((link) => link.dataset.section === section);
    if (activeLink && typeof activeLink.scrollIntoView === 'function') {
        activeLink.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    // Panels live inside one scroll container (.settings-main). Without this a
    // switch from a long panel to another keeps the previous scroll offset, so
    // the newly selected panel opens mid-way down with its heading off-screen.
    if (sectionChanged && typeof document.querySelector === 'function') {
        const main = document.querySelector('.settings-main');
        if (main) main.scrollTop = 0;
    }

    return true;
}

/**
 * Expose the settings navigation as a tab widget. The markup is a set of
 * <a href="#..."> links that swap in-page panels; to assistive technology that
 * is a tabbed interface, not a list of page links. Without these roles and
 * relationships screen readers announced plain links, gave no selected state,
 * and could not associate a link with the panel it controls.
 */
function applyTabSemantics() {
    // Tolerate minimal DOM shims (unit tests that only stub querySelectorAll).
    if (typeof document.querySelector !== 'function') return;
    const nav = document.querySelector('.settings-nav');
    if (!nav) return;
    if (!nav.hasAttribute('role')) {
        nav.setAttribute('role', 'tablist');
        nav.setAttribute('aria-label', 'Settings sections');
    }
    // Grouping wrappers and their headings are presentational inside a
    // tablist: only the tabs themselves should be exposed to assistive tech.
    document.querySelectorAll('.settings-nav .nav-section').forEach((group) => {
        group.setAttribute('role', 'presentation');
        group.querySelectorAll('h4').forEach((heading) => {
            heading.setAttribute('role', 'presentation');
        });
    });
    navLinks.forEach((link) => {
        const section = link.dataset.section;
        if (!link.id) link.id = `settings-tab-${section}`;
        link.setAttribute('role', 'tab');
        link.setAttribute('aria-controls', `${section}-section`);
        const panel = document.getElementById(`${section}-section`);
        if (panel && typeof panel.setAttribute === 'function') {
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', link.id);
        }
    });
}

function sectionFromHash() {
    const value = window.location.hash.slice(1);
    if (!value) return '';
    try {
        return decodeURIComponent(value);
    } catch {
        return '';
    }
}

/**
 * Sets up navigation between settings sections and restores hash deep links.
 * @function
 * @export
 * @name setupNavigation
 */
export function setupNavigation() {
    sections = [...document.querySelectorAll('.settings-section')];
    navLinks = [...document.querySelectorAll('.settings-nav a[data-section]')];

    console.log('setupNavigation: found', navLinks.length, 'nav links and', sections.length, 'sections');

    if (navLinks.length === 0) {
        console.error('No nav links found!');
        return;
    }

    applyTabSemantics();

    navLinks.forEach((link) => {
        if (boundNavLinks.has(link)) return;
        boundNavLinks.add(link);
        link.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();

            const section = link.dataset.section;
            if (!activateSection(section)) return;

            const nextHash = `#${encodeURIComponent(section)}`;
            if (window.location.hash !== nextHash) {
                window.history.pushState({ settingsSection: section }, '', `${window.location.pathname}${window.location.search}${nextHash}`);
            }

            if (document.body.classList.contains('mobile-layout')) {
                const sidebar = document.querySelector('.settings-sidebar');
                const overlay = document.querySelector('.mobile-overlay');
                sidebar?.classList.remove('open');
                overlay?.classList.remove('active');
                // This close path bypasses settings-page.js's closeSidebar,
                // so drop the drawer's Back guard here too; the guard leaves
                // the section entry pushed above untouched (see sync() in
                // ui/history-dismiss.js) and skips its stale marker on Back.
                unregisterHistoryDismiss('settings-sidebar');
                // Selecting a section is another close path for the settings
                // sidebar disclosure. Refresh the trigger so aria-expanded
                // does not stay "true" over a panel that is now hidden.
                document.getElementById('settings-mobile-menu-btn')
                    ?.setAttribute('aria-expanded', 'false');
            }
        });

        // ARIA tabs pattern: one Tab stop, arrows / Home / End move focus and
        // activate the target tab. Bound under the same WeakSet guard as the
        // click handler so repeat setupNavigation() calls cannot stack handlers.
        link.addEventListener('keydown', (event) => {
            const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
            if (!keys.includes(event.key)) return;
            const current = navLinks.indexOf(document.activeElement);
            if (current === -1) return;
            event.preventDefault();
            let next;
            if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = navLinks.length - 1;
            else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                next = (current + 1) % navLinks.length;
            } else {
                next = (current - 1 + navLinks.length) % navLinks.length;
            }
            const target = navLinks[next];
            // Automatic activation must go through the click path, not
            // activateSection() alone: the click handler is what pushStates
            // the `#section` hash and (via the capture-phase listener in
            // navigation-state.js) persists the section for hash-less
            // re-entry. Activating directly left the URL and the saved slot
            // naming the previous section, so reload/Back and close/reopen
            // restored the wrong tab after keyboard navigation. Focus first:
            // a programmatic click() does not reliably move focus, and the
            // roving-tabindex target must end up focused.
            target.focus();
            target.click();
        });
    });

    const applyHash = () => {
        const hashSection = sectionFromHash();
        // Not every hash is a settings-section deep link: the page also has
        // ordinary in-page anchors (the skip link targets #settings-main).
        const hashIsSection = !!hashSection
            && navLinks.some((link) => link.dataset.section === hashSection);
        if (hashIsSection) {
            if (activateSection(hashSection)) return;
            activateSection(navLinks[0].dataset.section);
            return;
        }
        // Back/Forward can land on the hash-less entry that opened settings.
        // That entry carries no section in the URL, but history.state names
        // the section it was showing (seeded by navigation-state.js), so
        // restore it instead of snapping to the first tab.
        const state = window.history && window.history.state;
        const stateSection = state && typeof state === 'object' ? state.settingsSection : '';
        const hashNamesOtherAnchor = !!hashSection
            && !!document.getElementById(hashSection);
        if ((!hashSection || hashNamesOtherAnchor) && stateSection && activateSection(stateSection)) return;
        // Following a non-section anchor is not a request for a settings pane;
        // keep the current selection rather than resetting to the first tab.
        if (hashNamesOtherAnchor) return;
        activateSection(navLinks[0].dataset.section);
    };

    if (!hashNavigationBound) {
        hashNavigationBound = true;
        window.addEventListener('hashchange', applyHash);
        window.addEventListener('popstate', (event) => {
            // An open settings drawer (or the marker entry it pushed) owns
            // this Back press: it was already dismissed, do not also replay
            // the settings-section entry underneath it. Mirrors the shell
            // popstate guard in app/listeners-shell.js; the shared guard
            // deduplicates the same event across listeners.
            if (handleHistoryPop(event)) return;
            applyHash();
        });
    }
    applyHash();
}
