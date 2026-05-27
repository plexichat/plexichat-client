# CSS Architecture

Documentation for the CSS architecture and styling system.

## Overview

The CSS is organized into themes and utilities for maintainable, scalable styling.

## Directory Structure

```
css/
+-- themes/          # Theme files
|   +-- classic.css  # Classic theme
|   +-- next.css     # Next-gen theme
+-- utilities/       # Utility classes
    +-- animations.css
    +-- helpers.css
    +-- responsive.css
```

## Themes

### Classic Theme
Traditional Discord-inspired design with familiar UI patterns.

### Next Theme
Modern, streamlined design with improved accessibility.

## Utilities

### Animations
Reusable animation classes for transitions and effects.

### Helpers
Common utility classes for spacing, display, and layout.

### Responsive
Media queries and responsive design utilities.

## Usage

Themes are loaded based on user preferences:

```javascript
import '/css/themes/classic.css';
// or
import '/css/themes/next.css';
```

Utilities are always available:

```javascript
import '/css/utilities/animations.css';
import '/css/utilities/helpers.css';
import '/css/utilities/responsive.css';
```

## Related Documentation

- [Themes README](themes/README.md) - Theme system details
- [Utilities README](utilities/README.md) - Utility classes