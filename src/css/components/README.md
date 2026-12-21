# Components CSS module

Use this module for reusable UI parts. You import it after `base/` in `src/css/entry-main.css:8`. You reuse variables from `src/css/base/variables.css` for color and spacing.

## Files

| File | What you style |
|------|----------------|
| `avatars.css` | User avatars, server icons, and presence dots. |
| `badges.css` | Notification, role, owner, and status badges. |
| `buttons.css` | Primary, secondary, ghost, danger, small, and full-width buttons. |
| `cards.css` | Settings, account, and profile cards. |
| `context-menu.css` | Right-click menus, items, separators, and danger items. |
| `emoji-picker.css` | Picker, category headers, grids, and custom emoji. |
| `inputs.css` | Text inputs, textareas, selects, and password toggles. |
| `mentions.css` | `@mention` highlights and autocomplete. |
| `modals.css` | Overlay, content, header, body, footer, and close button. |
| `tooltips.css` | Tooltip position, animation, and arrows. |
| `toast.css` | Toast position, variants, and slide animations. |

You find all 11 component files in `src/css/components/`.

## States

Style these states for each component:

*   Default and hover.
*   Active and focus.
*   Disabled (`:disabled` with `--text-disabled` ink on `--surface-disabled`, a dashed outline and `cursor: not-allowed`; never an opacity fade, which composites the label below AA).
*   `focus-visible` with `var(--focus-ring)` or `var(--ring)` for keyboard users.

## Theming

*   Use `var(--accent)` for primary actions and `var(--accent-hover)` for hover.
*   Use `var(--bg-secondary)` and `var(--bg-tertiary)` for surfaces.
*   Use `var(--text-muted)` and `var(--text-secondary)` for helper text.
*   Use `var(--border)` and `--color-border` aliases for borders.

Do not hard-code colors. When you change `data-theme`, components update automatically through variables.

## Layout mode

You support one layout mode: `theme-next`.

Apply it on `<body>`:

```html
<body class="theme-next">
```

You find overrides in `src/css/themes/next.css:7`. Test each component in `theme-next` because it changes density, top-bar height, and glass effects.

## Responsive behavior

*   Keep touch targets at least `44px` on mobile for `pointer: coarse` devices.
*   Keep focus rings visible for keyboard users.
*   Keep animations short with `var(--transition-fast)` and respect `prefers-reduced-motion`.

See `src/css/utilities/responsive.css` for breakpoint and mobile overlay behavior.

## Add a new component

1.  Create a new file in `src/css/components/`, for example `chips.css`.
2.  Import it in `src/css/entry-main.css` in the components block (lines 8–18).
3.  Use variables for every color, space, and radius value.
4.  Test in `dark` and `light` themes and in `theme-next`.
5.  Run `npm run lint` to check `stylelint` for `src/**/*.css`.
