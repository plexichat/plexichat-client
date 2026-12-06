# UI Utilities

Seventeen-file utility library providing reusable UI components, DOM helpers, theming, sanitization, and media utilities for the PlexiChat client.

## Overview

A comprehensive collection of UI utilities that provide common interface elements and functionality. The library includes components for avatars, context menus, modals, toasts, pickers, loading states, and more, along with utilities for DOM manipulation, sanitization, markdown rendering, and theme management.

## Architecture

```
UI Utilities
     │
     ├── Components
     │   ├── avatar.js — User avatar generation and display
     │   ├── context-menu.js — Right-click context menus
     │   ├── modal.js — Modal dialogs and overlays
     │   ├── toast.js — Toast notifications
     │   ├── loading.js — Loading indicators
     │   └── skeleton.js — Skeleton loading placeholders
     │
     ├── Utilities
     │   ├── format.js — Number/date/string formatting
     │   ├── media.js — Media file handling
     │   ├── pickers.js — Color/date/file pickers
     │   └── transcript.js — Transcript generation
     │
     ├── Core
     │   ├── theme.js — Theme management (light/dark)
     │   ├── sanitize.js — HTML sanitization
     │   ├── markdown.js — Markdown to HTML rendering
     │   ├── dom-loading.js — DOM ready detection
     │   └── capabilities.js — Feature detection
     │
     └── index.js — Barrel exports for all public symbols
```

## Key Files

| File | Purpose | Key Exports |
|------|---------|-------------|
| `index.js` | Barrel exports | All public symbols from sub-modules |
| `avatar.js` | User avatar generation | `createAvatar()`, `getInitials()`, `getAvatarColor()` |
| `context-menu.js` | Right-click context menus | `showContextMenu()`, `hideContextMenu()` |
| `modal.js` | Modal dialogs | `createModal()`, `showModal()`, `hideModal()` |
| `toast.js` | Toast notifications | `showToast()`, `hideToast()`, `toastTypes` |
| `theme.js` | Theme management | `setTheme()`, `getTheme()`, `toggleTheme()` |
| `sanitize.js` | HTML sanitization | `sanitizeHtml()`, `sanitizeAttribute()` |
| `markdown.js` | Markdown rendering | `renderMarkdown()`, `parseMarkdown()` |
| `loading.js` | Loading indicators | `createLoadingSpinner()`, `showLoading()` |
| `skeleton.js` | Skeleton placeholders | `createSkeleton()`, `skeletonTypes` |
| `format.js` | Formatting utilities | `formatNumber()`, `formatDate()`, `formatFileSize()` |
| `media.js` | Media handling | `isImage()`, `isVideo()`, `getMediaType()` |
| `pickers.js` | Picker components | `createColorPicker()`, `createDatePicker()` |
| `transcript.js` | Transcript generation | `generateTranscript()`, `formatTranscript()` |
| `dom-loading.js` | DOM ready detection | `onDomReady()`, `waitForSelector()` |
| `capabilities.js` | Feature detection | `supportsWebP()`, `hasClipboard()`, `isTouchDevice()` |
| `types.js` | Type definitions | TypeScript type definitions for UI components |

## Usage Examples

```javascript
import { createAvatar, showToast, createModal, sanitizeHtml } from './ui/index.js';

// Create user avatar
const avatar = createAvatar({ name: 'John Doe', size: 48 });

// Show toast notification
showToast({ message: 'Settings saved!', type: 'success' });

// Create modal dialog
const modal = createModal({
  title: 'Confirm Action',
  content: '<p>Are you sure?</p>',
  onConfirm: () => { /* ... */ }
});

// Sanitize HTML
const safeHtml = sanitizeHtml('<script>alert("xss")</script>');
// Returns: &lt;script&gt;alert("xss")&lt;/script&gt;
```

## Features

- **Theme Support**: Light/dark mode with CSS custom properties
- **Accessibility**: ARIA attributes, keyboard navigation, focus management
- **Sanitization**: XSS protection for user-generated content
- **Responsive**: Mobile-friendly components with touch support
- **Modular**: Import only what you need, tree-shakeable

## Related Code

- **Avatar**: `avatar.js:1-156` — User avatar generation and display
- **Context Menu**: `context-menu.js:1-198` — Right-click menu system
- **Modal**: `modal.js:1-267` — Modal dialog management
- **Toast**: `toast.js:1-189` — Toast notification system
- **Theme**: `theme.js:1-234` — Theme management and CSS custom properties
- **Sanitize**: `sanitize.js:1-178` — HTML sanitization for XSS protection
- **Markdown**: `markdown.js:1-289` — Markdown parser and renderer
- **Loading**: `loading.js:1-145` — Loading state indicators
- **Skeleton**: `skeleton.js:1-123` — Skeleton loading placeholders
- **Format**: `format.js:1-198` — Number, date, and file size formatting
- **Media**: `media.js:1-167` — Media file type detection and handling
- **Pickers**: `pickers.js:1-234` — Color, date, and file picker components
- **Transcript**: `transcript.js:1-178` — Transcript generation utilities
- **DOM Loading**: `dom-loading.js:1-89` — DOM ready state detection
- **Capabilities**: `capabilities.js:1-134` — Browser feature detection
- **Types**: `types.js:1-156` — TypeScript type definitions