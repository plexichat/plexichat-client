/**
 * Plexichat UI Utilities - Aggregated entry point.
 *
 * Re-exports every public symbol that was originally exported by the
 * monolithic ui.js so consumers importing from `../ui.js` / `../ui/`
 * continue to resolve every name.
 */

export { showToast } from './toast.js';

export {
    createDialog,
    openDialog,
    getActiveDialog,
    closeActiveDialog,
} from './dialog.js';

export { showPrompt } from './prompt.js';

export { showConfirm } from './confirm.js';

export {
    attachTooltip,
    detachTooltip,
    createTooltipManager,
    registerTooltip,
    initTooltips,
} from './tooltip.js';

export {
    createSkeleton,
    skeletonText,
    skeletonBlock,
    skeletonList,
    skeletonTable,
} from './skeleton-loader.js';

export { createEmptyState } from './empty-state.js';

export { createErrorState } from './error-state.js';

export { createStatusChip, STATUS_LABELS } from './status-chip.js';

export { createToastManager, showActionToast, dismissAllToasts } from './toast-manager.js';

export { createCommandPalette, fuzzyMatch } from './command-palette.js';

export {
    PCX_LOADING_MESSAGES,
    getLoadingMessage,
    renderSpinner,
    renderLoadingBlock,
    renderInlineLoading,
    renderMenuLoading,
} from './loading.js';

export {
    showElementLoading,
    hideElementLoading,
} from './dom-loading.js';

export {
    renderSkeletonChannels,
    renderSkeletonMessages,
    renderSkeletonMembers,
    renderSkeletonUserPanel,
} from './skeleton.js';

export {
    openModal,
    closeModal,
    closeAllModals,
    setupModalCloseHandlers,
    showForceUsernameChangeModal,
    showRateLimitModal,
    showAccountSuspendedModal,
} from './modal.js';

export {
    escapeHtml,
    escapeAttribute,
    escapeCssSelector,
    sanitizeUrl,
    sanitizeCssColor,
} from './sanitize.js';

export { default as ContextMenu } from './context-menu.js';

export { EmojiPicker, StickerPicker } from './lazy-pickers.js';

export { loadServerCapabilities } from './capabilities.js';

export { formatTimestamp } from './format.js';

export { renderMarkdown, scrollToMessage } from './markdown.js';

export {
    getAuthenticatedMediaUrl,
    getAvatarUrl,
    getServerIconUrl,
} from './media.js';

export {
    getAvatarColor,
    refreshAvatarCache,
    getAvatarInitials,
    renderAvatar,
    renderProfileAvatar,
    loadAvatarByUserId,
    loadServerIconByServerId,
} from './avatar.js';

export {
    applyTheme,
    applyLayoutMode,
    applyAccentColor,
    loadSavedTheme,
    setupSidebarToggle,
    loadCloudSettings,
    syncSettingToCloud,
} from './theme.js';

export { showTranscriptExportModal } from './transcript.js';

import { showToast } from './toast.js';
import {
    renderLoadingBlock,
    renderSpinner,
    renderInlineLoading,
    renderMenuLoading,
} from './loading.js';
import { showElementLoading, hideElementLoading } from './dom-loading.js';
import {
    renderSkeletonChannels,
    renderSkeletonMessages,
    renderSkeletonMembers,
    renderSkeletonUserPanel,
} from './skeleton.js';
import {
    openModal,
    closeModal,
    closeAllModals,
    setupModalCloseHandlers,
    showForceUsernameChangeModal,
    showRateLimitModal,
    showAccountSuspendedModal,
} from './modal.js';
import ContextMenu from './context-menu.js';
import { EmojiPicker, StickerPicker } from './lazy-pickers.js';
import { loadServerCapabilities } from './capabilities.js';
import { formatTimestamp } from './format.js';
import { renderMarkdown, scrollToMessage } from './markdown.js';
import {
    getAvatarColor,
    refreshAvatarCache,
    getAvatarInitials,
    renderAvatar,
    renderProfileAvatar,
    loadAvatarByUserId,
    loadServerIconByServerId,
} from './avatar.js';
import { getAvatarUrl, getServerIconUrl } from './media.js';
import {
    applyTheme,
    applyLayoutMode,
    applyAccentColor,
    loadSavedTheme,
    setupSidebarToggle,
    loadCloudSettings,
    syncSettingToCloud,
} from './theme.js';
import { showTranscriptExportModal } from './transcript.js';
import {
    escapeHtml,
    escapeAttribute,
    sanitizeUrl,
    sanitizeCssColor,
} from './sanitize.js';
import { copyToClipboard } from './clipboard.js';

// Preserve the original ui.js runtime globals so non-module callers keep working.
window.EmojiPicker = EmojiPicker;
window.StickerPicker = StickerPicker;

Object.assign(window, {
    showToast,
    openModal,
    closeModal,
    closeAllModals,
    setupModalCloseHandlers,
    showForceUsernameChangeModal,
    showAccountSuspendedModal,
    showRateLimitModal,
    showTranscriptExportModal,
    loadServerCapabilities,
    formatTimestamp,
    renderMarkdown,
    renderAvatar,
    getAvatarColor,
    getAvatarUrl,
    getAvatarInitials,
    getServerIconUrl,
    refreshAvatarCache,
    setupSidebarToggle,
    renderProfileAvatar,
    loadAvatarByUserId,
    applyTheme,
    applyAccentColor,
    applyLayoutMode,
    loadSavedTheme,
    loadCloudSettings,
    syncSettingToCloud,
    loadServerIconByServerId,
    ContextMenu,
    renderLoadingBlock,
    renderSpinner,
    renderInlineLoading,
    renderMenuLoading,
    showElementLoading,
    hideElementLoading,
    renderSkeletonChannels,
    renderSkeletonMessages,
    renderSkeletonMembers,
    renderSkeletonUserPanel,
    escapeHtml,
    escapeAttribute,
    sanitizeUrl,
    sanitizeCssColor,
    copyToClipboard,
    scrollToMessage,
});
