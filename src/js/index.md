# JavaScript Architecture

Documentation for the JavaScript architecture and module system.

## Overview

The JavaScript codebase is organized into entry points and feature modules.

## Directory Structure

```
js/
+-- entry-login.js      # Login page entry
+-- entry-main.js       # Main app entry
+-- entry-register.js   # Registration entry
+-- entry-settings.js   # Settings entry
+-- crypto.js           # Cryptography utilities
+-- friends/            # Friends management (ES modules)
+-- login.js            # Login logic
+-- mobile.js           # Mobile optimizations
+-- notifications.js    # Notification system
+-- register.js         # Registration logic
+-- servers.js          # Server management
+-- settings.js         # Settings management
+-- state.js            # State management
+-- telemetry.js        # Analytics
+-- ui.js               # UI utilities
+-- voice.js            # Voice chat
+-- websocket.js        # WebSocket client
```

## Entry Points

### entry-login.js
Handles login page initialization and authentication flow.

### entry-main.js
Main application entry point, initializes core features.

### entry-register.js
Registration page initialization and account creation.

### entry-settings.js
Settings page initialization and preference management.

## Feature Modules

### crypto.js
End-to-end encryption utilities using Web Crypto API.

### friends/
Friend list management, requests, and relationships (ES modules).

### notifications.js
Browser notification system and permission handling.

### servers.js
Server list, channel navigation, and server management.

### state.js
Centralized state management for application data.

### websocket.js
WebSocket connection management and event handling.

### voice.js
Voice chat functionality using WebRTC.

## Build System

The project uses Vite for building and bundling:

```bash
npm run dev    # Development server
npm run build  # Production build
npm run preview # Preview production build
```

## Related Documentation

- [WebSocket](../../docs/websocket/connection.md) - WebSocket protocol
- [API Reference](../../docs/api_reference.md) - API documentation