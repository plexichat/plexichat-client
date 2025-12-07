"""PlexiChat Web Client - Flask Application (Frontend Only)."""
from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from functools import wraps
import config

app = Flask(__name__)
app.secret_key = config.SECRET_KEY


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
    server_address = session.get("server_address", "http://localhost:8000").rstrip("/")
    api_url = f"{server_address}/api/v1"
    ws_url = server_address.replace("http://", "ws://").replace("https://", "wss://") + "/gateway"
    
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
    server_address = session.get("server_address", "http://localhost:8000").rstrip("/")
    api_url = f"{server_address}/api/v1"
    
    return render_template("settings.html",
                          api_url=api_url,
                          token=session.get("token", ""))


# ==================== Session Management Routes ====================

@app.route("/session/login", methods=["POST"])
def session_login():
    """Store login session data."""
    data = request.json
    session["token"] = data.get("token")
    session["user"] = data.get("user")
    session["server_address"] = data.get("server_address", "http://localhost:8000")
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


if __name__ == "__main__":
    app.run(host=config.HOST, port=config.PORT, debug=config.DEBUG)
