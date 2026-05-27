# Client Modules

This directory tree contains modular JavaScript components for the Plexichat web client.

## Structure

| Directory | Description |
|-----------|-------------|
| `messages/` | Message lifecycle: scrolling, state management, UI rendering |

## Purpose

Each subdirectory encapsulates a self-contained feature domain with its own state
management, DOM rendering, and event handling. Modules register their exports on
`window.*` for global access and communicate via `AppState` and the global API
layer (`PlexiAPI`, `WebSocketManager`).
