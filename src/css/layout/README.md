# Layout CSS Module

This directory contains styles for the main application layout structure.

## Files

### grid.css
CSS Grid and Flexbox utilities:
- Container classes
- Flex utilities
- Grid templates
- Gap utilities

### sidebar.css
Sidebar styles for both server and channel sidebars:
- Server sidebar (left-most, icon-based)
- Channel sidebar (channel list, DM list)
- Collapsible/compact modes
- Sidebar toggle button

### header.css
Top header/toolbar styles:
- Content header
- Header actions (search, notifications, pinned)
- Mobile menu button
- Notification dropdown

### main-content.css
Main content area styles:
- Messages container
- Welcome screen
- Content wrapper
- Scrolling behavior

### user-panel.css
Bottom user panel styles:
- User avatar and info
- Status display
- Action buttons (settings, etc.)
- Voice panel integration

## Layout Structure

```
┌─────────────────────────────────────────────────────────────────┐
│ [Header - content-header]                                       │
├────┬──────────┬─────────────────────────────────┬───────────────┤
│    │          │                                 │               │
│ S  │ Channel  │      Main Content Area          │   Members     │
│ e  │ Sidebar  │      (main-content)             │   Sidebar     │
│ r  │          │                                 │               │
│ v  │          │                                 │               │
│ e  │          ├─────────────────────────────────┤               │
│ r  │          │ [Message Input]                 │               │
├────┴──────────┴─────────────────────────────────┴───────────────┤
│ [User Panel]                                                    │
└─────────────────────────────────────────────────────────────────┘
```

## Theme Variations

Layout files define structure. Theme files (`/themes/`) modify spacing, sizing, and visual treatment based on the active layout mode (Next vs Classic).

## Responsive Behavior

Layout components include responsive breakpoints for tablet and mobile views. Mobile-specific styles handle sidebar visibility, touch interactions, and bottom navigation.
