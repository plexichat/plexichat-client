# Utilities CSS Module

This directory contains utility classes and helper styles.

## Files

### animations.css
Keyframe animations and transitions:
- Slide in/out animations
- Fade animations
- Bounce effects
- Typing indicator animation
- Highlight pulse
- Loading spinners

### responsive.css
Media queries and responsive utilities:
- Breakpoint definitions
- Mobile-specific styles
- Tablet adjustments
- Touch device optimizations
- Safe area handling (notched devices)
- PWA standalone mode

### helpers.css
Utility classes:
- `.hidden` - Hide elements
- Spacing utilities
- Text utilities (truncate, align)
- Flex utilities
- Visibility helpers
- Scrollbar styling

## Breakpoints

```css
/* Mobile: 0 - 480px */
@media (max-width: 480px) { }

/* Mobile landscape / Small tablet: 481px - 768px */
@media (max-width: 768px) { }

/* Tablet: 769px - 1024px */
@media (max-width: 1024px) { }

/* Desktop: 1025px+ */
@media (min-width: 1025px) { }
```

## Usage

Utility files are imported last in `main.css` to ensure they can override other styles when needed.

## Mobile Navigation

The responsive styles include a mobile bottom navigation bar that appears on small screens, replacing the desktop sidebar navigation.

## Touch Optimizations

Touch device styles increase tap target sizes and adjust hover behaviors for better mobile usability.
