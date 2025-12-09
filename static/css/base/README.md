# Base CSS Module

This directory contains foundational CSS files that establish the core styling foundation for PlexiChat.

## Files

### reset.css
CSS reset/normalize rules that ensure consistent rendering across browsers. Removes default browser styling and establishes a clean baseline.

### typography.css
Font definitions, text styles, and typographic utilities. Includes:
- Font family declarations
- Heading styles
- Text size utilities
- Line height and letter spacing

### variables.css
CSS custom properties (variables) that define the design system:
- Color palette (theme-agnostic base colors)
- Spacing scale (xs, sm, md, lg, xl)
- Border radius values
- Shadow definitions
- Typography scale
- Z-index layers
- Transition timing

## Usage

These files are imported first in `main.css` and provide the foundation for all other styles. The variables defined here are used throughout the application.

## Theme Integration

The variables in `variables.css` define default values. Theme-specific overrides are applied in `/themes/classic.css` and `/themes/next.css` which modify these variables based on the active layout mode.

Color themes (Dark, Light, Midnight, Forest, Ocean, Sunset, Nord) are applied via `[data-theme]` attribute selectors and override color-related variables.
