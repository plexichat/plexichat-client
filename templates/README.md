# HTML Templates

Jinja2 templates for the PlexiChat web client.

## Files

| Template | Purpose |
|----------|---------|
| `base.html` | Base template with common head/scripts |
| `login.html` | Login page with 2FA support |
| `register.html` | User registration page |
| `app.html` | Main application interface |
| `settings.html` | User settings page |

## Template Hierarchy

```
base.html
├── login.html
├── register.html
├── app.html
└── settings.html
```

## Base Template (`base.html`)

Provides common structure:
- HTML5 doctype and meta tags
- CSS stylesheet link
- Toast container
- Block definitions for content

### Blocks

```jinja2
{% block title %}Page Title{% endblock %}
{% block head %}<!-- Additional head content -->{% endblock %}
{% block content %}<!-- Page content -->{% endblock %}
{% block scripts %}<!-- Additional scripts -->{% endblock %}
```

## Login Page (`login.html`)

Features:
- Username/password form
- 2FA code input (shown when required)
- Server address configuration
- Link to registration

### 2FA Flow

1. User submits credentials
2. If 2FA enabled, server returns `two_factor_required`
3. 2FA input is shown
4. User enters TOTP code or backup code
5. On success, redirected to app

## Register Page (`register.html`)

Features:
- Username, email, password fields
- Password strength indicator
- Terms acceptance checkbox
- Link to login

## App Page (`app.html`)

Main application with three-column layout:

```
┌─────────┬──────────────┬─────────────────────────────┐
│ Server  │   Sidebar    │         Main Area           │
│  List   │              │                             │
│         │  - Channels  │  - Messages                 │
│         │  - Members   │  - Input                    │
│         │  - Friends   │                             │
└─────────┴──────────────┴─────────────────────────────┘
```

### JavaScript Configuration

The template passes server configuration to JavaScript:

```html
<script>
    window.PLEXICHAT_API_URL = '{{ api_url }}';
    window.PLEXICHAT_TOKEN = '{{ token }}';
    window.PLEXICHAT_WS_URL = '{{ ws_url }}';
</script>
```

### Modals

Includes modals for:
- Create/join server
- Create channel
- Add friend
- Server settings
- Invite management
- User profile

## Settings Page (`settings.html`)

Tabbed settings interface:

### Sections

1. **Account** - Username, email, avatar
2. **Security** - Password, 2FA, sessions
3. **Appearance** - Theme, accent color, font size
4. **Connections** - Server address, status

### 2FA Management

- Enable 2FA with QR code display
- Backup codes display
- Disable 2FA with verification

### Session Management

- View active sessions
- Revoke individual sessions
- Revoke all other sessions

## Styling

Templates use classes from `static/css/style.css`. Key patterns:

```html
<!-- Form groups -->
<div class="form-group">
    <label class="form-label">Username</label>
    <input type="text" class="form-input">
    <span class="error-message"></span>
</div>

<!-- Buttons -->
<button class="btn btn-primary">Submit</button>
<button class="btn btn-secondary">Cancel</button>

<!-- Modals -->
<div class="modal hidden" id="my-modal">
    <div class="modal-overlay"></div>
    <div class="modal-content">
        <!-- content -->
    </div>
</div>
```

## Flask Integration

Templates receive context from Flask routes:

```python
@app.route("/app")
def app_page():
    return render_template("app.html",
        api_url=api_url,
        ws_url=ws_url,
        token=session.get("token", ""),
        direct_api="true"
    )
```
