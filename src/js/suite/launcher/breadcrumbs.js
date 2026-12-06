// Nested collection breadcrumbs for the launcher item list.
//
// Collections can be nested via `parent_id`. The pure path builder walks that
// chain (guarding against cycles) and the renderer turns it into an accessible
// breadcrumb where every ancestor is a navigation action.

export function collectionPath(collections, collectionId) {
    const list = Array.isArray(collections) ? collections : [];
    const byId = new Map(list.map((item) => [String(item?.id ?? ''), item]));
    const path = [];
    const seen = new Set();
    let current = collectionId == null ? null : String(collectionId);
    while (current && byId.has(current) && !seen.has(current)) {
        seen.add(current);
        const item = byId.get(current);
        path.unshift({ id: current, name: item.name || 'Untitled' });
        const parent = item.parent_id ?? item.parentId ?? item.parent;
        current = parent == null || parent === '' ? null : String(parent);
    }
    return path;
}

export function renderCollectionBreadcrumb(path, onSelect) {
    const nav = document.createElement('nav');
    nav.className = 'plexisuite-collection-breadcrumb';
    nav.setAttribute('aria-label', 'Collection location');
    const list = document.createElement('ol');
    list.className = 'plexisuite-collection-crumbs';
    const chain = Array.isArray(path) ? path : [];
    chain.forEach((crumb, index) => {
        const li = document.createElement('li');
        const isLast = index === chain.length - 1;
        if (isLast) {
            const span = document.createElement('span');
            span.className = 'plexisuite-crumb is-current';
            span.setAttribute('aria-current', 'page');
            span.textContent = crumb.name;
            li.appendChild(span);
        } else {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'plexisuite-crumb';
            button.textContent = crumb.name;
            button.addEventListener('click', () => onSelect?.(crumb.id));
            li.appendChild(button);
        }
        list.appendChild(li);
    });
    nav.appendChild(list);
    return nav;
}
