// Every placeholder below is purely visual. They are painted into live
// regions (#channel-list, #members-list, #messages-list), so each root is
// aria-hidden: the region's aria-busy state is the single loading
// announcement, and the shimmer must never be exposed as content.

/**
 * Render skeleton channels
 * @param {number} [count=5] - Number of channels
 * @returns {string} Skeleton HTML
 */
export function renderSkeletonChannels(count = 5) {
    const html = [];
    for (let i = 0; i < count; i++) {
        const variant = i % 3 === 0 ? 'short' : i % 3 === 1 ? 'medium' : 'long';
        const widthClass = `skeleton-channel-${variant}`;
        html.push(`<div class="skeleton skeleton-channel-row ${widthClass}" aria-hidden="true"></div>`);
    }
    return html.join('');
}

/**
 * Render skeleton messages
 * @param {number} [count=8] - Number of messages
 * @returns {string} Skeleton HTML
 */
export function renderSkeletonMessages(count = 8) {
    const html = [];
    for (let i = 0; i < count; i++) {
        const isMine = i % 4 === 0;
        const rowStyle = isMine ? 'flex-row-reverse' : '';
        html.push(`
            <div class="skeleton-message-row ${rowStyle}" aria-hidden="true">
                <div class="skeleton skeleton-avatar" style="width: 38px; height: 38px;"></div>
                <div class="skeleton-message-body">
                    <div class="skeleton skeleton-text skeleton-line" style="width: ${60 + Math.random() * 20}%;"></div>
                    <div class="skeleton skeleton-text skeleton-line" style="width: ${40 + Math.random() * 30}%;"></div>
                    <div class="skeleton skeleton-text skeleton-line" style="width: ${30 + Math.random() * 25}%;"></div>
                </div>
            </div>
        `);
    }
    return html.join('');
}

/**
 * Render skeleton members
 * @param {number} [count=8] - Number of members
 * @returns {string} Skeleton HTML
 */
export function renderSkeletonMembers(count = 8) {
    const html = [];
    for (let i = 0; i < count; i++) {
        html.push(`
            <div class="skeleton-member-row" aria-hidden="true">
                <div class="skeleton skeleton-avatar" style="width: 32px; height: 32px;"></div>
                <div class="skeleton skeleton-text" style="width: 100px; height: 12px;"></div>
            </div>
        `);
    }
    return html.join('');
}

/**
 * Render skeleton user panel
 * @returns {string} Skeleton HTML
 */
export function renderSkeletonUserPanel() {
    return `
        <div class="skeleton-user-panel" aria-hidden="true">
            <div class="skeleton skeleton-avatar" style="width: 32px; height: 32px;"></div>
            <div style="flex: 1; min-width: 0;">
                <div class="skeleton skeleton-text" style="width: 70%; height: 12px; margin-bottom: 4px;"></div>
                <div class="skeleton skeleton-text" style="width: 45%; height: 10px;"></div>
            </div>
        </div>
    `;
}

window.renderSkeletonChannels = renderSkeletonChannels;
window.renderSkeletonMessages = renderSkeletonMessages;
window.renderSkeletonMembers = renderSkeletonMembers;
window.renderSkeletonUserPanel = renderSkeletonUserPanel;