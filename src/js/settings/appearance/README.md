# Settings appearance module

The `src/js/settings/appearance/` module controls theme and layout. It persists choices to `localStorage` and syncs them to the cloud.

## File structure

| File | Description |
|---|---|
| `index.js` | Handles all appearance settings. |

## Exports

| Export | Description |
|---|---|
| `setupTheme()` | Bind listeners for theme, accent, font size, compact mode, timestamps, sidebar, and layout. |
| `loadSavedTheme()` | Load theme and accent from `localStorage` and apply them to the DOM. |
| `syncSettingToCloud(key, value)` | Sync a single setting to `PUT /api/v1/users/@me/settings/{key}` or `PUT /api/v1/users/@me/settings/bulk`. |

`syncSettingToCloud` is re-exported from `../ui/theme.js`. That file is the single writer for cloud settings.

## Settings

| Setting | Control | Storage |
|---|---|---|
| Theme | Radio `input[name="theme"]` | `localStorage` key `plexichat-theme` and `PUT /api/v1/users/@me/settings/theme` |
| Accent color | Radio `input[name="accent"]` | `localStorage` key `plexichat-accent` and `PUT /api/v1/users/@me/settings/accent_color` |
| Font size | Range `#font-size` | `localStorage` key `plexichat-font-size` and `PUT /api/v1/users/@me/settings/font_size` |
| Compact mode | Checkbox `#compact-mode` | `localStorage` key `plexichat-compact` and `PUT /api/v1/users/@me/settings/compact_mode` |
| Desktop notifications | Checkbox `#desktop-notifications` | `localStorage` key `plexichat-browser-notif` (browser-wide preference) |
| Notification sounds | Checkbox `#notification-sounds` | `localStorage` key `plexichat-sound-enabled` (browser-wide preference) |
| Direct message notifications | Checkbox `#dm-notifications` | Cloud setting `dm_notifications` + per-user `localStorage` mirror `plexichat-dm-notif:<userId>` |
| Mention notifications | Checkbox `#mention-notifications` | Cloud setting `mention_notifications` + per-user `localStorage` mirror `plexichat-mention-notif:<userId>` |
| Daily digest | Checkbox `#daily-digest` | Cloud setting `daily_digest` + per-user `localStorage` mirror `plexichat-daily-digest:<userId>` (off by default) |
| Always show timestamps | Checkbox `#always-show-timestamps` | `localStorage` key `plexichat-hide-timestamps` and `PUT /api/v1/users/@me/settings/always_show_timestamps` |
| Collapsible sidebar | Checkbox `#collapsible-sidebar` | `localStorage` key `plexichat-collapsible-sidebar` and `PUT /api/v1/users/@me/settings/collapsible_sidebar` |
| Layout mode | Radio `input[name="layout-mode"]` | `localStorage` key `plexichat-layout-mode` and `PUT /api/v1/users/@me/settings/layout_mode` |

The DM and mention preferences are account settings: a toggle writes the local
mirror for an instant UI update, then syncs `dm_notifications` /
`mention_notifications` through the canonical cloud writer. The daily digest
uses the same flow for `daily_digest`, but is opt-in: its default (both in the
switch and on the server) is off, and a failed write reverts it to the prior
value. On load the cloud
settings loader reflects the server values back into the checkboxes and the
mirror, so the controls never disagree with the account. A refused write (or a
blocked localStorage) reverts the switch and reports the failure instead of
claiming success. The local mirror is namespaced by user id via
`notificationPreferenceKey()`, so a same-browser account switch cannot carry
one account's choice into another. The unsuffixed bare key is used only when no
identity is available (anonymous / tests).

## Usage

1.  Call `loadSavedTheme()` on page load to apply persisted values.
2.  Call `setupTheme()` to bind change handlers.
3.  When a toggle changes, `setupTheme()` calls `syncSettingToCloud(key, value)` to persist the change.

```javascript
import { setupTheme, loadSavedTheme } from './js/settings/appearance/index.js';

loadSavedTheme();
setupTheme();
```

## Cloud sync

*   Read all settings from `GET /api/v1/users/@me/settings`.
*   Write a single key to `PUT /api/v1/users/@me/settings/{key}`.
*   Write multiple keys to `PUT /api/v1/users/@me/settings/bulk` (see settings bulk handler, line 147).
*   `syncSettingToCloud` in `ui/theme.js` debounces writes.
*   Messaging toggles are routed to the messaging settings API.

## Related configuration

Defaults are defined in `config_defaults.py`:

| Key | Line | Default value |
|---|---|---|
| `server.host` | 54 | `127.0.0.1` |
| `api_prefix` | 131 | `/api/v1` |
| `tls.enabled` | 599 | TLS object with `enabled`, `cert_path`, `key_path` |
| `voice.sfu_backend` | 399 | `aiortc` |

## Rate limits and health

*   Rate limits (see `config_defaults.py:270`): global 25000, per-user 10000, per-IP 5000 requests per 60 seconds.
*   Test readiness with `GET /api/v1/ready` (see `health.py:18`).
*   Fetch full health at `GET /api/v1/health`.

## Platform and gateway

| Component | Version or value |
|---|---|
| PostgreSQL | 18 |
| Valkey | 9.1.1 |
| Python | 3.14 |
| Gateway path | `/gateway` (see `gateway.py:261`) |
| Opcodes | 50, 60–67 |
| Intents | 20, 21 |

Request intents when opening the gateway connection.

## Security

*   OAuth PKCE uses `code_challenge` method `S256` (see `oauth.py:128`).
*   RBAC rejects wildcard `*` at `roles.py:200`.

## Data shapes

*   Channels use `channel_type` (see `servers.py:87`).
*   Messages include `read_by` as `ReaderInfo` objects (see `messages.py:94`).
