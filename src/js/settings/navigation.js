/**
 * Settings Module - Navigation
 * @module settings/navigation
 */

let sections = [];
let navLinks = [];
let hashNavigationBound = false;
const boundNavLinks = new WeakSet();

function activateSection(section) {
    if (!section) return false;

    const targetSection = document.getElementById(`${section}-section`);
    if (!targetSection) return false;

    navLinks.forEach((link) => {
        const isActive = link.dataset.section === section;
        link.classList.toggle('active', isActive);
        if (isActive) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
    sections.forEach((candidate) => {
        candidate.classList.toggle('active', candidate === targetSection);
    });

    return true;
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
            }
        });
    });

    const applyHash = () => {
        const hashSection = sectionFromHash();
        if (!hashSection || !activateSection(hashSection)) {
            activateSection(navLinks[0].dataset.section);
        }
    };

    if (!hashNavigationBound) {
        hashNavigationBound = true;
        window.addEventListener('hashchange', applyHash);
        window.addEventListener('popstate', applyHash);
    }
    applyHash();
}
