# HTML Templates

Jinja2 templates for the PlexiChat web client.

## Current templates

| Template | Purpose |
|----------|---------|
| `base.html` | Shared document shell, asset loading, and common blocks |
| `login.html` | Login form, 2FA support, optional server selector, OAuth entry points |
| `register.html` | Registration form and invite-aware registration flow |
| `forgot_password.html` | Start password reset flow |
| `reset_password.html` | Complete password reset with a reset token |
| `app.html` | Main authenticated application shell |
| `settings.html` | Settings UI for account, security, sessions, appearance, and related preferences |

All current templates extend `base.html`.

## `app.html`

The authenticated app template injects the runtime values the frontend needs:

- `window.PLEXICHAT_API_URL`
- `window.PLEXICHAT_WS_URL`
- `window.PLEXICHAT_DEFAULT_SERVER`
- `window.PLEXICHAT_VERSION`
- `window.PLEXICHAT_INITIAL_ROUTE`

It then initializes the API client with the session token via `PlexiAPI.init(...)`.

## Auth templates

`login.html` and `register.html` both receive values such as:

- `default_server`
- `client_version`
- `hide_server_field`

When `hide_server_field` is false, the auth pages render a visible server-address input. When it is true, they keep the server value hidden for single-server deployments.

## `settings.html`

The settings template includes UI for areas that are implemented by the current frontend code, including:

- account/profile settings
- security and 2FA controls
- session management
- appearance and layout preferences
- notifications and privacy settings
- connection/server preferences

## Flask route integration

The Flask app renders these templates from `app.py` and passes the values needed for the page being served. The most important context values currently used by the templates are:

- `api_url`
- `ws_url`
- `token`
- `default_server`
- `client_version`
- `hide_server_field`
- `initial_route`

## Styling and assets

Template styling comes from `static/css/main.css` and the modular assets pulled in from `static/js/`.
