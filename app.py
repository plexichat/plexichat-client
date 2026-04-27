"""Plexichat Web Client - Flask application serving the static frontend."""

import json
import urllib.request
import urllib.parse
import os
import re
import ipaddress
import socket
import time
import secrets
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
from flask_compress import Compress  # type: ignore
from flask_limiter import Limiter  # type: ignore
from flask_limiter.util import get_remote_address  # type: ignore
from functools import wraps
from typing import Callable, Any, Optional, Dict, Union, Tuple
import config
from utils.security import get_csp_nonce, create_security_middleware
import utils.logger as logger

# Import blueprints
from blueprints import auth_bp, session_bp, assets_bp, health_bp

app = Flask(__name__)
app.secret_key = config.SECRET_KEY
if getattr(config, "TRUSTED_HOSTS", None):
    app.config["TRUSTED_HOSTS"] = config.TRUSTED_HOSTS

# Register blueprints
app.register_blueprint(auth_bp)
app.register_blueprint(session_bp)
app.register_blueprint(assets_bp)
app.register_blueprint(health_bp)

# Enable compression
Compress(app)

# Rate limiting
limiter = Limiter(
    app,
    key_func=get_remote_address,
    default_limits=["200 per minute", "50 per second"],
    storage_uri="memory://",
)

# Cache for bundled assets (only used in development without Vite build)
_bundle_cache = {}

# DNS resolution cache with TTL and security improvements
# Uses cache key salting to prevent cache poisoning attacks
_dns_cache: Dict[str, Tuple[str, float, str]] = {}
_DNS_CACHE_TTL = 30  # 30 seconds — short TTL to mitigate DNS rebinding attacks
_CACHE_SALT = secrets.token_hex(16)  # Salt for cache keys to prevent poisoning


def _get_cache_key(hostname: str) -> str:
    """Generate a salted cache key for hostname to prevent cache poisoning."""
    import hashlib
    key = f"{_CACHE_SALT}:{hostname.lower()}"
    return hashlib.sha256(key.encode()).hexdigest()[:16]


def _resolve_hostname_with_cache(hostname: str) -> str:
    """
    Resolve hostname to IP address with caching and security improvements.

    Args:
        hostname: The hostname to resolve

    Returns:
        The resolved IP address
    """
    now = time.time()
    cache_key = _get_cache_key(hostname)

    # Check cache with salted key
    if cache_key in _dns_cache:
        ip, timestamp, original_hostname = _dns_cache[cache_key]
        if now - timestamp < _DNS_CACHE_TTL:
            # Verify hostname matches to prevent cache poisoning
            if original_hostname.lower() == hostname.lower():
                return ip
            else:
                # Cache key collision - remove entry
                del _dns_cache[cache_key]

    # Resolve and cache
    try:
        ip = socket.gethostbyname(hostname)
        _dns_cache[cache_key] = (ip, now, hostname.lower())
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


@app.after_request
def after_request(response):
    """Add security headers and log request duration."""
    if hasattr(g, 'request_start'):
        duration = time.time() - g.request_start
        logger.info(  # type: ignore
            f"[{g.request_id}] {request.method} {request.path} - {response.status_code} ({duration:.3f}s)"
        )
    return response


@app.before_request
def before_request() -> None:
    """Set secure cookie flag, generate CSP nonce, and add request context."""
    is_secure: bool = (
        request.is_secure or request.headers.get("X-Forwarded-Proto", "http") == "https"
    )
    app.config["SESSION_COOKIE_SECURE"] = is_secure
    g.csp_nonce = get_csp_nonce()
    
    # Add request context for logging
    g.request_id = secrets.token_hex(8)
    g.request_start = time.time()
    
    logger.info(  # type: ignore
        f"[{g.request_id}] {request.method} {request.path} from {get_remote_address()}"
    )


@app.context_processor
def inject_globals():
    """Inject global variables and helpers into templates."""
    from utils.security import get_csp_nonce

    def versioned_static(filename):
        return f"{url_for('static', filename=filename)}?v={config.CLIENT_VERSION}"

    def vite_asset(entry_name):
        """Get the hashed asset URL from Vite manifest."""
        if _vite_manifest and entry_name in _vite_manifest:
            return url_for('static', filename=_vite_manifest[entry_name]['file'])
        # Fallback for development or if manifest not available
        return f"/{entry_name}.js"

    return {
        "csp_nonce": get_csp_nonce(),
        "client_version": config.CLIENT_VERSION,
        "versioned_static": versioned_static,
        "vite_asset": vite_asset,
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


# ==================== Error Handlers ====================


@app.errorhandler(404)
def not_found(error):
    """Custom 404 error page."""
    return render_template("error.html", error_code=404, error_message="Page not found"), 404


@app.errorhandler(500)
def internal_error(error):
    """Custom 500 error page."""
    logger.error(f"Internal server error: {error}")  # type: ignore
    return render_template("error.html", error_code=500, error_message="Internal server error"), 500


@app.errorhandler(403)
def forbidden(error):
    """Custom 403 error page."""
    return render_template("error.html", error_code=403, error_message="Access forbidden"), 403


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
