"""PlexiChat Web Client - Flask Application serving static frontend."""
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, g
from functools import wraps
import config
from utils.security import get_csp_nonce, create_security_middleware

app = Flask(__name__)
app.secret_key = config.SECRET_KEY

# Session configuration for proper cookie handling
cookie_config = getattr(config, 'COOKIE_CONFIG', {})
app.config['SESSION_COOKIE_SECURE'] = cookie_config.get('secure', True)
app.config['SESSION_COOKIE_HTTPONLY'] = cookie_config.get('httponly', True)
app.config['SESSION_COOKIE_SAMESITE'] = cookie_config.get('samesite', 'Lax')
app.config['PERMANENT_SESSION_LIFETIME'] = cookie_config.get('session_lifetime', 604800)

# Security configuration
security_config = {'security': getattr(config, 'SECURITY_CONFIG', {})}

# Register security middleware (CSP, HSTS, etc.)
create_security_middleware(app, security_config)


@app.before_request
def before_request():
    """Set secure cookie flag based on request scheme and generate CSP nonce."""
    is_secure = request.is_secure or request.headers.get('X-Forwarded-Proto', 'http') == 'https'
    app.config['SESSION_COOKIE_SECURE'] = is_secure
    # Generate CSP nonce for this request
    g.csp_nonce = get_csp_nonce()


def login_required(f):
    """Decorator to require authentication."""
    @wraps(f)
    def decorated(*args, **kwargs):
        if "token" not in session:
            return redirect(url_for("login_page"))
        return f(*args, **kwargs)
    return decorated


# ==================== Page Routes ====================

@app.route("/")
def index():
    """Home page - redirect to app or login."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return redirect(url_for("login_page"))


@app.route("/login")
def login_page():
    """Login page."""
    # Check for force_logout parameter - clears session and shows login
    if request.args.get("force_logout") == "1":
        session.clear()
        # Redirect to clean login URL without the parameter
        return redirect(url_for("login_page"))
    
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("login.html", default_server=config.DEFAULT_SERVER_ADDRESS, client_version=config.CLIENT_VERSION)


@app.route("/register")
def register_page():
    """Registration page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("register.html", default_server=config.DEFAULT_SERVER_ADDRESS, client_version=config.CLIENT_VERSION)


@app.route("/org/<org_name>/login")
def org_login_page(org_name):
    """Organization-specific login page."""
    # Check for force_logout parameter - clears session and shows login
    if request.args.get("force_logout") == "1":
        session.clear()
        return redirect(url_for("org_login_page", org_name=org_name))
    
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("login.html", 
                          default_server=config.DEFAULT_SERVER_ADDRESS,
                          org_name=org_name,
                          is_org_login=True,
                          client_version=config.CLIENT_VERSION)


@app.route("/org/<org_name>/register")
def org_register_page(org_name):
    """Organization-specific registration page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("register.html", 
                          default_server=config.DEFAULT_SERVER_ADDRESS,
                          org_name=org_name,
                          is_org_register=True,
                          client_version=config.CLIENT_VERSION)


@app.route("/invite/<invite_code>")
def invite_page(invite_code):
    """Invite code landing page."""
    if "token" in session:
        return redirect(url_for("app_page") + f"?invite={invite_code}")
    return render_template("register.html", 
                          default_server=config.DEFAULT_SERVER_ADDRESS,
                          invite_code=invite_code,
                          is_invite_register=True,
                          client_version=config.CLIENT_VERSION)


@app.route("/add-friend/<user_id>")
def add_friend_page(user_id):
    """Add friend via QR code - redirects to app with friend request."""
    if "token" in session:
        return redirect(url_for("app_page") + f"?add_friend={user_id}")
    # If not logged in, redirect to login with return URL
    return redirect(url_for("login_page") + f"?next=/add-friend/{user_id}")


@app.route("/app")
@app.route("/app/servers/<server_id>")
@app.route("/app/servers/<server_id>/channels/<channel_id>")
@app.route("/app/dms")
@app.route("/app/dms/<channel_id>")
@app.route("/app/friends")
@login_required
def app_page(server_id=None, channel_id=None):
    """Main application page."""
    # Get the API server address from session (set during login)
    # Browser makes direct requests to the API server
    api_server = session.get("server_address", config.DEFAULT_SERVER_ADDRESS)
    
    # Ensure it has the /api/v1 suffix
    api_url = api_server.rstrip("/")
    if not api_url.endswith("/api/v1"):
        api_url = api_url + "/api/v1"
    
    # WebSocket URL - same host as API but ws:// or wss://
    ws_url = api_server.rstrip("/").replace("http://", "ws://").replace("https://", "wss://") + "/gateway"
    
    initial_route = {
        "server_id": server_id,
        "channel_id": channel_id,
        "path": request.path
    }
    
    return render_template("app.html", 
                          api_url=api_url,
                          ws_url=ws_url,
                          token=session.get("token", ""),
                          client_version=config.CLIENT_VERSION,
                          initial_route=initial_route)


@app.route("/settings")
@login_required
def settings_page():
    """User settings page."""
    api_server = session.get("server_address", config.DEFAULT_SERVER_ADDRESS)
    api_url = api_server.rstrip("/")
    if not api_url.endswith("/api/v1"):
        api_url = api_url + "/api/v1"
    
    return render_template("settings.html",
                          api_url=api_url,
                          token=session.get("token", ""))


# ==================== Session Management Routes ====================

@app.route("/session/login", methods=["POST"])
def session_login():
    """Store login session data."""
    data = request.json
    if not data or not data.get("token"):
        return jsonify({"success": False, "error": "Missing token"}), 400
    
    session.permanent = True
    session["token"] = data.get("token")
    session["user"] = data.get("user")
    session["server_address"] = data.get("server_address", config.DEFAULT_SERVER_ADDRESS)
    session.modified = True
    
    # Create response and set cookie for API server media access
    response = jsonify({"success": True})
    # Set cookie that will be sent to API server for media requests
    # SameSite=None allows cross-origin requests, Secure required for SameSite=None
    is_secure = request.is_secure or request.headers.get('X-Forwarded-Proto', 'http') == 'https'
    response.set_cookie(
        'plexichat_token',
        data.get("token"),
        httponly=True,
        secure=is_secure,
        samesite='None' if is_secure else 'Lax',
        max_age=604800  # 7 days
    )
    return response


@app.route("/session/logout", methods=["POST"])
def session_logout():
    """Clear session data."""
    session.clear()
    response = jsonify({"success": True})
    # Clear the API token cookie
    response.delete_cookie('plexichat_token')
    return response


@app.route("/session/server", methods=["POST"])
def session_set_server():
    """Set the server address in session."""
    data = request.json
    server_address = data.get("server_address", "").rstrip("/")
    if server_address:
        session["server_address"] = server_address
        return jsonify({"success": True, "server_address": server_address})
    return jsonify({"error": {"code": 400, "message": "Invalid server address"}}), 400


@app.route("/session/server", methods=["GET"])
def session_get_server():
    """Get the current server address."""
    return jsonify({
        "server_address": session.get("server_address", config.DEFAULT_SERVER_ADDRESS),
        "token": session.get("token")
    })


@app.route("/favicon.ico")
def favicon():
    """Serve favicon from static folder."""
    return redirect(url_for("static", filename="favicon.svg"))


if __name__ == "__main__":
    app.run(host=config.HOST, port=config.PORT, debug=config.DEBUG)
