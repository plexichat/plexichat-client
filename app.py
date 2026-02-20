"""Plexichat Web Client - Flask Application serving static frontend."""

import json
import urllib.request
import urllib.parse
import os
import re
import ipaddress
from flask import (
    Flask,
    render_template,
    request,
    jsonify,
    session,
    redirect,
    url_for,
    g,
    Response,
    make_response,
    send_from_directory
)
from werkzeug.middleware.proxy_fix import ProxyFix
from functools import wraps
from typing import Callable, Any, Optional, Dict, Union, Tuple
import config
from utils.security import get_csp_nonce, create_security_middleware
import utils.logger as logger

app = Flask(__name__)
app.secret_key = config.SECRET_KEY

# Cache for bundled assets
_bundle_cache = {}

# Initialize common-utils logger
logger.setup(
    log_dir="logs",
    level="DEBUG" if config.DEBUG else "INFO",
)

# Trust proxy headers (X-Forwarded-Proto, X-Forwarded-Host, etc.)
# This ensures url_for generates https:// URLs when behind a reverse proxy
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

# Session configuration for proper cookie handling
cookie_config: Dict[str, Any] = getattr(config, "COOKIE_CONFIG", {})
app.config["SESSION_COOKIE_SECURE"] = cookie_config.get("secure", True)
app.config["SESSION_COOKIE_HTTPONLY"] = cookie_config.get("httponly", True)
app.config["SESSION_COOKIE_SAMESITE"] = cookie_config.get("samesite", "Lax")
app.config["PERMANENT_SESSION_LIFETIME"] = cookie_config.get("session_lifetime", 604800)

# Security configuration
security_config: Dict[str, Any] = {"security": getattr(config, "SECURITY_CONFIG", {})}

# Register security middleware (CSP, HSTS, etc.)
create_security_middleware(app, security_config)


@app.before_request
def before_request() -> None:
    """Set secure cookie flag based on request scheme and generate CSP nonce."""
    is_secure: bool = (
        request.is_secure or request.headers.get("X-Forwarded-Proto", "http") == "https"
    )
    app.config["SESSION_COOKIE_SECURE"] = is_secure
    # Generate CSP nonce for this request
    g.csp_nonce = get_csp_nonce()


@app.context_processor
def versioned_static_processor():
    """Context processor to provide a versioned static URL helper."""
    def versioned_static(filename):
        return f"{url_for('static', filename=filename)}?v={config.CLIENT_VERSION}"
    return dict(versioned_static=versioned_static)


def login_required(f: Callable[..., Any]) -> Callable[..., Any]:
    """Decorator to require authentication."""

    @wraps(f)
    def decorated(*args: Any, **kwargs: Any) -> Union[Response, str]:
        if "token" not in session:
            return redirect(url_for("login_page"))
        return f(*args, **kwargs)

    return decorated


def _normalize_server_address(raw_value: str) -> Optional[str]:
    """Validate and normalize a backend server origin to prevent SSRF."""
    if not raw_value:
        return None

    value = raw_value.strip()
    if len(value) > 500:
        return None

    parsed = urllib.parse.urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None

    host = (parsed.hostname or "").strip().lower()
    if not host:
        return None

    if config.ALLOWED_SERVER_HOSTS and host not in config.ALLOWED_SERVER_HOSTS:
        return None

    allow_private = bool(getattr(config, "ALLOW_PRIVATE_SERVER_ADDRESS", False))
    if not allow_private:
        if host in {"localhost", "::1"} or host.endswith(".local"):
            return None
        try:
            ip = ipaddress.ip_address(host)
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_reserved
                or ip.is_multicast
                or ip.is_unspecified
            ):
                return None
        except ValueError:
            # Non-IP hostname; allow when not explicitly blocked.
            pass

    return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")


def _get_session_server_address() -> str:
    """Get a validated server address from session, falling back to default."""
    session_value = session.get("server_address", "")
    normalized = _normalize_server_address(session_value) if session_value else None
    if normalized:
        return normalized

    default_normalized = _normalize_server_address(config.DEFAULT_SERVER_ADDRESS)
    if default_normalized:
        return default_normalized

    # Final safe fallback if config is misconfigured.
    return "http://127.0.0.1:8000"


# ==================== Page Routes ====================


@app.route("/")
def index() -> Response:
    """Home page - redirect to app or login."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return redirect(url_for("login_page"))


@app.route("/login")
def login_page() -> Union[Response, str]:
    """Login page."""
    # Check for force_logout parameter - clears session and shows login
    if request.args.get("force_logout") == "1":
        session.clear()
        # Redirect to clean login URL without the parameter
        return redirect(url_for("login_page"))

    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template(
        "login.html",
        default_server=config.DEFAULT_SERVER_ADDRESS,
        client_version=config.CLIENT_VERSION,
        hide_server_field=config.HIDE_SERVER_ADDRESS_FIELD,
        oauth_google_enabled=config.OAUTH_GOOGLE_ENABLED,
        oauth_github_enabled=config.OAUTH_GITHUB_ENABLED,
        oauth_microsoft_enabled=config.OAUTH_MICROSOFT_ENABLED,
    )


@app.route("/register")
def register_page() -> Union[Response, str]:
    """Registration page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template(
        "register.html",
        default_server=config.DEFAULT_SERVER_ADDRESS,
        client_version=config.CLIENT_VERSION,
        hide_server_field=config.HIDE_SERVER_ADDRESS_FIELD,
    )


@app.route("/forgot-password")
def forgot_password_page() -> str:
    """Forgot password page."""
    return render_template(
        "forgot_password.html",
        csp_nonce=g.csp_nonce
    )


@app.route("/robots.txt")
def robots_txt() -> Response:
    """Serve robots.txt."""
    return send_from_directory(app.static_folder, "robots.txt")


@app.route("/reset-password")
def reset_password_page() -> str:
    """Reset password page."""
    token = request.args.get("token", "")
    return render_template(
        "reset_password.html",
        token=token,
        csp_nonce=g.csp_nonce
    )


@app.route("/invite/<invite_code>")
def invite_page(invite_code: str) -> Union[Response, str]:
    """Invite code landing page."""
    if "token" in session:
        return redirect(url_for("app_page") + f"?invite={invite_code}")
    return render_template(
        "register.html",
        default_server=config.DEFAULT_SERVER_ADDRESS,
        invite_code=invite_code,
        is_invite_register=True,
        client_version=config.CLIENT_VERSION,
        hide_server_field=config.HIDE_SERVER_ADDRESS_FIELD,
    )


@app.route("/add-friend/<user_id>")
def add_friend_page(user_id: str) -> Response:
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
def app_page(server_id: Optional[str] = None, channel_id: Optional[str] = None) -> str:
    """Main application page."""
    # Get the API server address from session (set during login)
    # Browser makes direct requests to the API server
    api_server: str = _get_session_server_address()

    # Ensure it has the /api/v1 suffix
    api_url: str = api_server.rstrip("/")
    if not api_url.endswith("/api/v1"):
        api_url = api_url + "/api/v1"

    # WebSocket URL - same host as API but ws:// or wss://
    ws_url: str = (
        api_server.rstrip("/").replace("http://", "ws://").replace("https://", "wss://")
        + "/gateway"
    )

    initial_route: Dict[str, Optional[str]] = {
        "server_id": server_id,
        "channel_id": channel_id,
        "path": request.path,
    }

    return render_template(
        "app.html",
        api_url=api_url,
        ws_url=ws_url,
        default_server=config.DEFAULT_SERVER_ADDRESS,
        token=session.get("token", ""),
        client_version=config.CLIENT_VERSION,
        initial_route=initial_route,
    )


@app.route("/settings")
@login_required
def settings_page() -> str:
    """User settings page."""
    api_server: str = _get_session_server_address()
    api_url: str = api_server.rstrip("/")
    if not api_url.endswith("/api/v1"):
        api_url = api_url + "/api/v1"

    return render_template(
        "settings.html",
        api_url=api_url,
        default_server=config.DEFAULT_SERVER_ADDRESS,
        token=session.get("token", ""),
        client_version=config.CLIENT_VERSION,
        hide_server_field=config.HIDE_SERVER_ADDRESS_FIELD
    )


# ==================== Session Management Routes ====================


@app.route("/oauth/login/<provider>")
def oauth_login(provider: str) -> Response:
    """Redirect to OAuth provider."""
    api_server = _get_session_server_address()
    api_url = f"{api_server.rstrip('/')}/api/v1"

    # Callback URL for the provider to return to (this Flask app)
    callback_url = url_for("oauth_callback", provider=provider, _external=True)

    # Get authorization URL from backend
    try:
        query = urllib.parse.urlencode({"redirect_uri": callback_url})
        backend_url = f"{api_url}/auth/oauth/{provider}/login?{query}"

        with urllib.request.urlopen(backend_url) as response:
            data = json.loads(response.read().decode())
            auth_url = data.get("url")
            # Store state and optional PKCE verifier for verification in callback
            session[f"oauth_state_{provider}"] = data.get("state")
            if data.get("code_verifier"):
                session[f"oauth_verifier_{provider}"] = data.get("code_verifier")
            return redirect(auth_url)
    except Exception as e:
        return redirect(
            url_for("login_page", error=f"OAuth initiation failed: {str(e)}")
        )


@app.route("/oauth/callback/<provider>")
def oauth_callback(provider: str) -> Response:
    """Handle OAuth callback."""
    code = request.args.get("code")
    state = request.args.get("state")

    if not code:
        return redirect(url_for("login_page", error="OAuth failed: No code provided"))

    # Verify state
    saved_state = session.pop(f"oauth_state_{provider}", None)
    if not state or state != saved_state:
        logger.warning(
            f"OAuth state mismatch for {provider}. Expected {saved_state}, got {state}"
        )
        return redirect(
            url_for("login_page", error="Security verification failed: State mismatch")
        )

    api_server = _get_session_server_address()
    api_url = f"{api_server.rstrip('/')}/api/v1"
    callback_url = url_for("oauth_callback", provider=provider, _external=True)

    # Exchange code for token via backend
    try:
        payload = {
            "code": code,
            "state": state or "",
            "redirect_uri": callback_url
        }
        
        # Add code verifier if we have one
        verifier = session.pop(f"oauth_verifier_{provider}", None)
        if verifier:
            payload["code_verifier"] = verifier

        backend_url = f"{api_url}/auth/oauth/{provider}/callback"
        
        req = urllib.request.Request(
            backend_url,
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"}
        )

        with urllib.request.urlopen(req) as response:
            data = json.loads(response.read().decode())

            if data.get("status") == "success":
                # Store session data
                session.permanent = True
                session["token"] = data.get("token")
                session["user"] = data.get("user")
                session["server_address"] = api_server
                session.modified = True

                # Redirect to app
                resp = redirect(url_for("app_page"))

                # Set cookie for media access
                is_secure = (
                    request.is_secure
                    or request.headers.get("X-Forwarded-Proto", "http") == "https"
                )
                resp.set_cookie(
                    "plexichat_token",
                    data.get("token"),
                    httponly=True,
                    secure=is_secure,
                    samesite="None" if is_secure else "Lax",
                    max_age=604800,
                )
                return resp
            elif data.get("status") == "two_factor_required":
                # Handle 2FA case (future enhancement: redirect to a 2FA page)
                return redirect(
                    url_for("login_page", error="2FA required. Please log in normally.")
                )
            else:
                return redirect(url_for("login_page", error="OAuth login failed"))

    except Exception as e:
        return redirect(url_for("login_page", error=f"OAuth callback failed: {str(e)}"))


@app.route("/session/login", methods=["POST"])
def session_login() -> Union[Tuple[Response, int], Response]:
    """Store login session data."""
    data: Optional[Dict[str, Any]] = request.json
    if not data or not data.get("token"):
        return jsonify({"success": False, "error": "Missing token"}), 400

    session.permanent = True
    session["token"] = data.get("token")
    session["user"] = data.get("user")
    requested_server = data.get("server_address", config.DEFAULT_SERVER_ADDRESS)
    normalized_server = _normalize_server_address(requested_server)
    if not normalized_server:
        return jsonify({"success": False, "error": "Invalid server address"}), 400
    session["server_address"] = normalized_server
    session.modified = True

    # Create response and set cookie for API server media access
    response: Response = jsonify({"success": True})
    # Set cookie that will be sent to API server for media requests
    # SameSite=None allows cross-origin requests, Secure required for SameSite=None
    is_secure: bool = (
        request.is_secure or request.headers.get("X-Forwarded-Proto", "http") == "https"
    )
    response.set_cookie(
        "plexichat_token",
        data.get("token"),
        httponly=True,
        secure=is_secure,
        samesite="None" if is_secure else "Lax",
        max_age=604800,  # 7 days
    )
    return response


@app.route("/session/logout", methods=["POST"])
def session_logout() -> Response:
    """Clear session data."""
    session.clear()
    response: Response = jsonify({"success": True})
    # Clear the API token cookie
    response.delete_cookie("plexichat_token")
    return response


@app.route("/session/server", methods=["POST"])
def session_set_server() -> Union[Tuple[Response, int], Response]:
    """Set the server address in session."""
    data: Optional[Dict[str, Any]] = request.json
    server_address: str = data.get("server_address", "") if data else ""
    normalized = _normalize_server_address(server_address)
    if normalized:
        session["server_address"] = normalized
        return jsonify({"success": True, "server_address": normalized})
    return jsonify({"error": {"code": 400, "message": "Invalid server address"}}), 400


@app.route("/session/server", methods=["GET"])
def session_get_server() -> Response:
    """Get the current server address."""
    return jsonify(
        {
            "server_address": _get_session_server_address(),
            "token": session.get("token"),
        }
    )


@app.route("/favicon.ico")
def favicon() -> Response:
    """Serve favicon from static folder."""
    return redirect(url_for("static", filename="favicon.svg"))


@app.route("/health")
def health() -> Response:
    """Health check endpoint for infrastructure monitoring."""
    return jsonify({"status": "healthy", "service": "plexichat-client"}), 200


# ==================== Bundling Routes ====================

@app.route("/bundle/<type>")
def bundle_assets(type: str) -> Response:
    """Bundle multiple assets into a single response."""
    files = request.args.get("files", "").split(",")
    if not files:
        return Response("", mimetype="text/css" if type == "css" else "application/javascript")

    # Check cache first if not in debug mode
    cache_key = f"{type}:{','.join(files)}"
    if not config.DEBUG and cache_key in _bundle_cache:
        cached_content = _bundle_cache[cache_key]
        response = make_response(cached_content)
        response.headers["Content-Type"] = (
            "text/css" if type == "css" else "application/javascript"
        )
        response.headers["Cache-Control"] = "public, max-age=604800"
        return response

    content = []
    base_dir = os.path.join(app.root_path, "static", type)
    
    for filename in files:
        if not filename:
            continue
        # Basic security check to prevent path traversal
        if ".." in filename or filename.startswith("/"):
            continue
            
        file_path = os.path.join(base_dir, filename)
        if os.path.exists(file_path):
            with open(file_path, "r", encoding="utf-8") as f:
                file_content = f.read()
                
                # If it's javascript, strip ES6 imports and exports for bundling
                if type == "js":
                    # Strip imports: import ... from '...'
                    file_content = re.sub(r'^import\s+[\s\S]*?from\s+[\'"].*?[\'"]\s*;?\s*$', '', file_content, flags=re.MULTILINE)
                    # Strip simple imports: import '...'
                    file_content = re.sub(r'^import\s+[\'"].*?[\'"]\s*;?\s*$', '', file_content, flags=re.MULTILINE)
                    # Convert exports: export const X -> const X
                    file_content = re.sub(r'^export\s+(const|let|var|function|class)\s+', r'\1 ', file_content, flags=re.MULTILINE)
                    # Strip named exports at end of file: export { ... }
                    file_content = re.sub(r'^export\s+\{[\s\S]*?\}\s*;?\s*$', '', file_content, flags=re.MULTILINE)
                    # Strip default exports: export default ...
                    file_content = re.sub(r'^export\s+default\s+.*?;?\s*$', '', file_content, flags=re.MULTILINE)

                content.append(f"/* --- {filename} --- */\n")
                content.append(file_content)
                content.append("\n")
        else:
            logger.warning(f"Bundle: File not found: {file_path}")

    combined = "".join(content)
    response = make_response(combined)
    response.headers["Content-Type"] = "text/css" if type == "css" else "application/javascript"
    # Set cache headers for 7 days
    if not config.DEBUG:
        response.headers["Cache-Control"] = "public, max-age=604800"
        _bundle_cache[cache_key] = combined

    return response


if __name__ == "__main__":
    app.run(host=config.HOST, port=config.PORT, debug=config.DEBUG)
