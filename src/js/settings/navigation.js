/**
 * Settings Module - Navigation
 * @module settings/navigation
 */

/**
 * Sets up the navigation between settings sections
 * @function
 * @export
 * @name setupNavigation
 */
export function setupNavigation() {
    sections = document.querySelectorAll('.settings-section');
    navLinks = document.querySelectorAll('.settings-nav a[data-section]');

    console.log('setupNavigation: found', navLinks.length, 'nav links and', sections.length, 'sections');

    if (navLinks.length === 0) {
        console.error('No nav links found!');
        return;
    }

    navLinks.forEach((link) => {
        console.log('Adding handler to:', link.dataset.section);
        link.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const section = link.dataset.section;
            console.log('Clicked:', section);

            navLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');

            sections.forEach(s => s.classList.remove('active'));
            const targetSection = document.getElementById(`${section}-section`);
            if (targetSection) {
                targetSection.classList.add('active');
                console.log('Activated section:', targetSection.id);
            } else {
                console.error('Section not found:', `${section}-section`);
            }

            if (document.body.classList.contains('mobile-layout')) {
                const sidebar = document.querySelector('.settings-sidebar');
                const overlay = document.querySelector('.mobile-overlay');
                if (sidebar) sidebar.classList.remove('open');
                if (overlay) overlay.classList.remove('active');
            }
        });
    });
}

// State is managed in state.js - re-export for backward compatibility
export { sections, navLinks } from './state.js';