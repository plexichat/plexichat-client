"""Plexichat Web Client - Flask application serving the static frontend."""

import json
import urllib.request
import urllib.parse
import os
import re
import ipaddress
import socket
import time
from flask import (  # type: ignore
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
    send_from_directory,
)
from werkzeug.middleware.proxy_fix import ProxyFix  # type: ignore
from functools import wraps
from typing import Callable, Any, Optional, Dict, Union, Tuple
import config
from utils.security import get_csp_nonce, create_security_middleware
import utils.logger as logger

app = Flask(__name__)
app.secret_key = config.SECRET_KEY
if getattr(config, "TRUSTED_HOSTS", None):
    app.config["TRUSTED_HOSTS"] = config.TRUSTED_HOSTS

# Cache for bundled assets
_bundle_cache = {}

# DNS resolution cache with TTL (30 seconds — short to mitigate DNS rebinding SSRF)
# A shorter TTL reduces the window for TOCTOU attacks where a domain resolves
# to a public IP on first check but to a private IP on subsequent requests.
_dns_cache: Dict[str, Tuple[str, float]] = {}
_DNS_CACHE_TTL = 30  # 30 seconds — short TTL to mitigate DNS rebinding attacks


def _resolve_hostname_with_cache(hostname: str) -> str:
    """
    Resolve hostname to IP address with caching.

    Args:
        hostname: The hostname to resolve

    Returns:
        The resolved IP address
    """
    now = time.time()

    # Check cache
    if hostname in _dns_cache:
        ip, timestamp = _dns_cache[hostname]
        if now - timestamp < _DNS_CACHE_TTL:
            return ip

    # Resolve and cache
    try:
        ip = socket.gethostbyname(hostname)
        _dns_cache[hostname] = (ip, now)
        return ip
    except socket.gaierror:
        # Return hostname if resolution fails
        return hostname


# Initialize common-utils logger
logger.setup(  # type: ignore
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
def inject_globals():
    """Inject global variables and helpers into templates."""
    from utils.security import get_csp_nonce

    def versioned_static(filename):
        return f"{url_for('static', filename=filename)}?v={config.CLIENT_VERSION}"

    return {
        "csp_nonce": get_csp_nonce(),
        "client_version": config.CLIENT_VERSION,
        "versioned_static": versioned_static,
    }


def login_required(f: Callable[..., Any]) -> Callable[..., Any]:
    """Decorator to require authentication."""

    @wraps(f)
    def decorated(*args: Any, **kwargs: Any) -> Union[Response, str]:
        if "token" not in session:
            return redirect(url_for("login_page"))
        return f(*args, **kwargs)

    return decorated


def _enforce_same_origin_state_change() -> Optional[Tuple[Response, int]]:
    """Require same-origin Origin/Referer for cookie-authenticated state-changing endpoints."""
    origin = request.headers.get("Origin", "").strip()
    referer = request.headers.get("Referer", "").strip()
    fetch_site = request.headers.get("Sec-Fetch-Site", "").strip().lower()

    allowed_origins = _get_allowed_origins()

    def _origin_matches(url: str) -> bool:
        try:
            parsed = urllib.parse.urlparse(url)
            if not parsed.scheme or not parsed.netloc:
                return False
            return f"{parsed.scheme}://{parsed.netloc}".rstrip("/") in allowed_origins
        except Exception:
            return False

    if origin:
        if not _origin_matches(origin):
            return jsonify({"success": False, "error": "CSRF validation failed"}), 403
        return None

    if referer:
        if not _origin_matches(referer):
            return jsonify({"success": False, "error": "CSRF validation failed"}), 403
        return None

    if fetch_site == "same-origin":
        return None

    # Fail closed when browser context omits both headers for state-changing requests.
    return jsonify({"success": False, "error": "CSRF validation failed"}), 403


def _get_expected_origin() -> str:
    """Return the configured public origin when available, else the validated request origin."""
    if getattr(config, "CLIENT_PUBLIC_ORIGIN", ""):
        return config.CLIENT_PUBLIC_ORIGIN.rstrip("/")
    return request.host_url.rstrip("/")


def _get_allowed_origins() -> set[str]:
    """Return acceptable same-origin values for the current request context."""
    origins = {request.host_url.rstrip("/")}
    configured_origin = getattr(config, "CLIENT_PUBLIC_ORIGIN", "").rstrip("/")
    if configured_origin:
        origins.add(configured_origin)
    return {origin for origin in origins if origin}


def _build_external_url(endpoint: str, **values: Any) -> str:
    """Build an absolute URL without relying on untrusted forwarded host headers."""
    return f"{_get_expected_origin()}{url_for(endpoint, _external=False, **values)}"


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
        import socket

        if host in {"localhost", "::1"} or host.endswith(".local"):
            return None

        # SECURITY: Resolve hostname to IP to prevent DNS rebinding and private IP access via domain
        try:
            # Check if host is already an IP
            ip = ipaddress.ip_address(host)
            resolved_ips = [str(ip)]
        except ValueError:
            # It's a hostname, resolve it
            try:
                _, _, ip_list = socket.gethostbyname_ex(host)
                resolved_ips = ip_list
            except (socket.gaierror, socket.herror):
                return None

        for ip_str in resolved_ips:
            try:
                ip = ipaddress.ip_address(ip_str)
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
                return None

    return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")


def _is_valid_session_token(token: Any) -> bool:
    """Validate session token input before persisting it to session/cookies."""
    if not isinstance(token, str):
        return False

    normalized = token.strip()
    if not normalized or len(normalized) > 8192:
        return False

    return not any(ord(ch) < 32 or ord(ch) == 127 for ch in normalized)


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


def _validate_backend_url(url: str) -> bool:
    """Validate backend callback URL assembled from a trusted server origin."""
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return False

        # Ensure we're not allowing anything that looks like a file or local scheme
        if parsed.scheme == "file":
            return False

        return True
    except Exception:
        return False


def _get_safe_backend_request_url(url: str) -> Tuple[str, str]:
    """
    Validate and resolve a backend URL to its IP address to prevent DNS rebinding.
    Returns (safe_url_with_ip, original_hostname).
    """
    parsed = urllib.parse.urlparse(url)
    hostname = (parsed.hostname or "").strip().lower()

    if not hostname:
        raise ValueError("Invalid URL: missing hostname")

    # Standard normalization and security check
    # This also enforces ALLOWED_SERVER_HOSTS and private IP blocking
    normalized_base = _normalize_server_address(f"{parsed.scheme}://{parsed.netloc}")
    if not normalized_base:
        raise ValueError(f"Forbidden backend server address: {hostname}")

    # Resolve IP now to prevent TOCTOU DNS rebinding (with caching)
    try:
        # Use cached DNS resolution
        resolved_ip = _resolve_hostname_with_cache(hostname)
    except Exception as e:
        raise ValueError(f"DNS resolution failed for {hostname}: {e}")

    # Reconstruct URL using IP instead of hostname
    netloc = resolved_ip
    if parsed.port:
        netloc = f"{resolved_ip}:{parsed.port}"

    safe_url = urllib.parse.urlunparse(
        (
            parsed.scheme,
            netloc,
            parsed.path,
            parsed.params,
            parsed.query,
            parsed.fragment,
        )
    )

    return safe_url, hostname


# ==================== Page Routes ====================


@app.route("/")
def index() -> Response:
    """Home page - redirect to app or login."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return redirect(url_for("login_page"))


@app.route("/login", methods=["GET", "POST"])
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
    return render_template("forgot_password.html")


@app.route("/robots.txt")
def robots_txt() -> Response:
    """Serve robots.txt."""
    return send_from_directory(app.static_folder, "robots.txt")


@app.route("/reset-password")
def reset_password_page() -> str:
    """Reset password page."""
    token = request.args.get("token", "")
    return render_template("reset_password.html", token=token)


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
        token=session.get("token"),
        default_server=config.DEFAULT_SERVER_ADDRESS,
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
        token=session.get("token"),
        default_server=config.DEFAULT_SERVER_ADDRESS,
        client_version=config.CLIENT_VERSION,
        hide_server_field=config.HIDE_SERVER_ADDRESS_FIELD,
    )


# ==================== Session Management Routes ====================


@app.route("/oauth/login/<provider>")
def oauth_login(provider: str) -> Response:
    """Redirect to OAuth provider."""
    api_server = _get_session_server_address()
    api_url = f"{api_server.rstrip('/')}/api/v1"
    # nosec B310
    # Callback URL for the provider to return to (this Flask app)
    callback_url = _build_external_url("oauth_callback", provider=provider)

    # Get authorization URL from backend
    try:
        query = urllib.parse.urlencode({"redirect_uri": callback_url})
        backend_url = f"{api_url}/auth/oauth/{provider}/login?{query}"

        # SECURITY: Get safe URL with resolved IP and original hostname
        safe_url, original_host = _get_safe_backend_request_url(backend_url)

        # Manually set Host header to match the original hostname for the target server
        req = urllib.request.Request(safe_url)
        req.add_header("Host", original_host)

        with urllib.request.urlopen(req) as response:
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
        logger.warning(  # type: ignore
            f"OAuth state mismatch for {provider}. Expected {saved_state}, got {state}"
        )
        return redirect(
            url_for("login_page", error="Security verification failed: State mismatch")
        )

    api_server = _get_session_server_address()
    api_url = f"{api_server.rstrip('/')}/api/v1"
    callback_url = _build_external_url("oauth_callback", provider=provider)

    # Exchange code for token via backend
    try:
        payload = {"code": code, "state": state or "", "redirect_uri": callback_url}

        # Add code verifier if we have one
        verifier = session.pop(f"oauth_verifier_{provider}", None)
        if verifier:  # nosec B310
            payload["code_verifier"] = verifier

        backend_url = f"{api_url}/auth/oauth/{provider}/callback"

        # SECURITY: Get safe URL with resolved IP and original hostname
        safe_url, original_host = _get_safe_backend_request_url(backend_url)

        req = urllib.request.Request(
            safe_url,
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json", "Host": original_host},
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
                    samesite="Lax",  # SECURITY: Use Lax to prevent CSRF. None should only be used if explicitly required for cross-origin.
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
    csrf_error = _enforce_same_origin_state_change()
    if csrf_error:
        return csrf_error

    data: Optional[Dict[str, Any]] = request.json
    if not data or not data.get("token"):
        return jsonify({"success": False, "error": "Missing token"}), 400

    token = data.get("token")
    if not _is_valid_session_token(token):
        return jsonify({"success": False, "error": "Invalid token"}), 400

    user = data.get("user")
    if user is not None and not isinstance(user, dict):
        return jsonify({"success": False, "error": "Invalid user payload"}), 400

    requested_server = data.get("server_address", config.DEFAULT_SERVER_ADDRESS)
    normalized_server = _normalize_server_address(requested_server)
    if not normalized_server:
        return jsonify({"success": False, "error": "Invalid server address"}), 400
    session.clear()
    session.permanent = True
    session["token"] = token.strip() if token else token
    session["user"] = user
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
        token.strip() if token else "",
        httponly=True,
        secure=is_secure,
        samesite="Lax",  # SECURITY: Changed from 'None' if secure to 'Lax' to mitigate CSRF risks.
        max_age=604800,  # 7 days
    )
    return response


@app.route("/session/logout", methods=["POST"])
def session_logout() -> Union[Tuple[Response, int], Response]:
    """Clear session data."""
    csrf_error = _enforce_same_origin_state_change()
    if csrf_error:
        return csrf_error

    session.clear()
    response: Response = jsonify({"success": True})
    # Clear the API token cookie
    response.delete_cookie("plexichat_token")
    return response


@app.route("/session/server", methods=["POST"])
def session_set_server() -> Union[Tuple[Response, int], Response]:
    """Set the server address in session."""
    csrf_error = _enforce_same_origin_state_change()
    if csrf_error:
        return csrf_error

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
    if not files or (len(files) == 1 and not files[0]):
        return Response(
            "", mimetype="text/css" if type == "css" else "application/javascript"
        )

    # SECURITY: Limit the number of files in a single bundle to prevent DoS
    MAX_BUNDLE_FILES = 50
    if len(files) > MAX_BUNDLE_FILES:
        return jsonify(
            {
                "error": {
                    "code": 400,
                    "message": f"Too many files in bundle (max {MAX_BUNDLE_FILES})",
                }
            }
        ), 400

    # Check cache first if not in debug mode
    cache_version = request.args.get("v", "")
    cache_key = f"{type}:{cache_version}:{','.join(files)}"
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
        # SECURITY: Prevent path traversal by ensuring the file is within the static directory
        # We allow subdirectories but normalize them to prevent /../ attacks
        clean_filename = filename.replace("\\", "/").lstrip("/")
        file_path = os.path.join(base_dir, clean_filename)

        # Double check that the resolved path is still within the base_dir
        if not os.path.abspath(file_path).startswith(os.path.abspath(base_dir)):
            logger.warning(f"Bundle: Traversal attempt blocked: {file_path}")  # type: ignore
            continue
        if os.path.exists(file_path):
            with open(file_path, "r", encoding="utf-8") as f:
                file_content = f.read()

                # If it's javascript, strip ES6 imports and exports for bundling
                if type == "js":
                    # Robustly strip imports and exports while preserving content.
                    # This is still regex-based, so it's a best-effort strip for bundling.
                    # Strip imports: import ... from '...'; or import '...';
                    file_content = re.sub(
                        r'^\s*import\s+[\s\S]*?from\s+[\'"].*?[\'"]\s*;?\s*$',
                        "",
                        file_content,
                        flags=re.MULTILINE,
                    )
                    file_content = re.sub(
                        r'^\s*import\s+[\'"].*?[\'"]\s*;?\s*$',
                        "",
                        file_content,
                        flags=re.MULTILINE,
                    )
                    # Convert exports: export const X -> const X
                    file_content = re.sub(
                        r"^\s*export\s+(const|let|var|function|class)\s+",
                        r"\1 ",
                        file_content,
                        flags=re.MULTILINE,
                    )
                    # Strip named/default exports at end or middle: export { ... }; or export default ...;
                    file_content = re.sub(
                        r"^\s*export\s+\{[\s\S]*?\}\s*;?\s*$",
                        "",
                        file_content,
                        flags=re.MULTILINE,
                    )
                    file_content = re.sub(
                        r"^\s*export\s+default\s+.*?;?\s*$",
                        "",
                        file_content,
                        flags=re.MULTILINE,
                    )

                content.append(f"/* --- {filename} --- */\n")
                content.append(file_content)
                content.append("\n")
        else:
            logger.warning(f"Bundle: File not found: {file_path}")  # type: ignore

    combined = "".join(content)
    response = make_response(combined)
    response.headers["Content-Type"] = (
        "text/css" if type == "css" else "application/javascript"
    )
    # Set cache headers for 7 days
    if not config.DEBUG:
        response.headers["Cache-Control"] = "public, max-age=604800"
        _bundle_cache[cache_key] = combined

    return response


@app.route("/static/<path:filename>")
def serve_static(filename):
    """Serve static files with proper caching headers for production."""
    response = send_from_directory(app.static_folder, filename)

    # Add cache headers for static assets in production
    if not config.DEBUG:
        # Cache JS, CSS, SVG, and font files for 7 days
        if any(
            filename.endswith(ext)
            for ext in [".js", ".css", ".svg", ".woff", ".woff2", ".ttf", ".otf"]
        ):
            response.headers["Cache-Control"] = "public, max-age=604800, immutable"
            response.headers["Expires"] = "Thu, 31 Dec 2025 23:59:59 GMT"
        # Cache images for 1 day
        elif any(
            filename.endswith(ext)
            for ext in [".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico"]
        ):
            response.headers["Cache-Control"] = "public, max-age=86400"

    return response


if __name__ == "__main__":
    app.run(host=config.HOST, port=config.PORT, debug=config.DEBUG)
