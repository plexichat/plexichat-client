"""PlexiChat Web Client - Flask Application with API Proxy."""
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, Response
from functools import wraps
import requests
import config

app = Flask(__name__)
app.secret_key = config.SECRET_KEY

# Session configuration for proper cookie handling
# Detect if we're behind a proxy (Tailscale funnel, nginx, etc.)
# SESSION_COOKIE_SECURE should be True when accessed via HTTPS
app.config['SESSION_COOKIE_SECURE'] = False  # Will be set dynamically based on request
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['PERMANENT_SESSION_LIFETIME'] = 86400 * 7  # 7 days

# Trust proxy headers for proper HTTPS detection
app.config['PREFERRED_URL_SCHEME'] = 'https'

# Internal API server address for proxying
INTERNAL_API_SERVER = "http://127.0.0.1:8000"


@app.before_request
def before_request():
    """Set secure cookie flag based on request scheme."""
    # Check if request is HTTPS (directly or via proxy)
    is_secure = request.is_secure or request.headers.get('X-Forwarded-Proto', 'http') == 'https'
    app.config['SESSION_COOKIE_SECURE'] = is_secure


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
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("login.html", default_server=config.DEFAULT_SERVER_ADDRESS)


@app.route("/register")
def register_page():
    """Registration page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("register.html", default_server=config.DEFAULT_SERVER_ADDRESS)


@app.route("/org/<org_name>/login")
def org_login_page(org_name):
    """Organization-specific login page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("login.html", 
                          default_server=config.DEFAULT_SERVER_ADDRESS,
                          org_name=org_name,
                          is_org_login=True)


@app.route("/org/<org_name>/register")
def org_register_page(org_name):
    """Organization-specific registration page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("register.html", 
                          default_server=config.DEFAULT_SERVER_ADDRESS,
                          org_name=org_name,
                          is_org_register=True)


@app.route("/invite/<invite_code>")
def invite_page(invite_code):
    """Invite code landing page - redirects to org registration."""
    if "token" in session:
        # User is logged in, redirect to accept invite flow
        return redirect(url_for("app_page") + f"?invite={invite_code}")
    return render_template("register.html", 
                          default_server=config.DEFAULT_SERVER_ADDRESS,
                          invite_code=invite_code,
                          is_invite_register=True)


@app.route("/app")
@app.route("/app/servers/<server_id>")
@app.route("/app/servers/<server_id>/channels/<channel_id>")
@app.route("/app/dms")
@app.route("/app/dms/<channel_id>")
@app.route("/app/friends")
@login_required
def app_page(server_id=None, channel_id=None):
    """Main application page with optional deep linking."""
    # Detect if we're behind HTTPS proxy
    is_secure = request.is_secure or request.headers.get('X-Forwarded-Proto', 'http') == 'https'
    scheme = "https" if is_secure else "http"
    ws_scheme = "wss" if is_secure else "ws"
    host = request.host
    
    # Use the proxy URL (same origin) for API calls
    # This allows the client to work through the Tailscale funnel
    api_url = f"{scheme}://{host}/api/v1"
    
    # For WebSocket, we need to connect to the API server
    # If behind funnel, use the API funnel URL; otherwise use internal server
    # The API server is on port 8000, client on 5000/8443
    if 'tail' in host or is_secure:
        # Behind Tailscale funnel - use the API funnel URL
        # API is at plexichat-app.tail79f345.ts.net (port 443 default)
        api_host = host.replace(':8443', '')  # Remove client port if present
        ws_url = f"{ws_scheme}://{api_host}/gateway"
    else:
        # Local development - connect directly to API server
        ws_url = INTERNAL_API_SERVER.replace("http://", "ws://").replace("https://", "wss://") + "/gateway"
    
    # Pass route info to template for client-side navigation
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
    # Use the proxy URL (same origin) for API calls
    scheme = "https" if request.is_secure else "http"
    host = request.host
    api_url = f"{scheme}://{host}/api/v1"
    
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
    
    session.permanent = True  # Use permanent session for longer lifetime
    session["token"] = data.get("token")
    session["user"] = data.get("user")
    session["server_address"] = data.get("server_address", "http://localhost:8000")
    session.modified = True  # Ensure session is saved
    return jsonify({"success": True})


@app.route("/session/logout", methods=["POST"])
def session_logout():
    """Clear session data."""
    session.clear()
    return jsonify({"success": True})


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
        "server_address": session.get("server_address", "http://localhost:8000"),
        "token": session.get("token")
    })


# ==================== API Proxy Routes ====================

@app.route("/api/<path:path>", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
def api_proxy(path):
    """Proxy API requests to the internal API server."""
    # Build the target URL
    target_url = f"{INTERNAL_API_SERVER}/api/{path}"
    
    # Handle OPTIONS preflight
    if request.method == "OPTIONS":
        response = Response()
        response.headers["Access-Control-Allow-Origin"] = request.headers.get("Origin", "*")
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, Accept, Origin, X-Requested-With"
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Max-Age"] = "600"
        return response
    
    # Forward the request
    headers = {}
    for key, value in request.headers:
        if key.lower() not in ["host", "content-length"]:
            headers[key] = value
    
    try:
        resp = requests.request(
            method=request.method,
            url=target_url,
            headers=headers,
            data=request.get_data(),
            params=request.args,
            timeout=30,
            allow_redirects=False
        )
        
        # Build response
        excluded_headers = ["content-encoding", "content-length", "transfer-encoding", "connection"]
        response_headers = [(k, v) for k, v in resp.raw.headers.items() if k.lower() not in excluded_headers]
        
        response = Response(resp.content, resp.status_code, response_headers)
        
        # Add CORS headers
        origin = request.headers.get("Origin")
        if origin:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Credentials"] = "true"
        
        return response
    except requests.exceptions.RequestException as e:
        return jsonify({"error": {"code": 502, "message": f"API server unavailable: {str(e)}"}}), 502


@app.route("/gateway")
def gateway_proxy():
    """WebSocket gateway - redirect to API server."""
    # WebSocket proxying requires special handling, redirect for now
    return jsonify({"error": {"code": 501, "message": "WebSocket proxy not implemented. Connect directly to API server."}}), 501


if __name__ == "__main__":
    app.run(host=config.HOST, port=config.PORT, debug=config.DEBUG)
