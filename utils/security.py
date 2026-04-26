"""
Security utilities for Plexichat client.

Provides:
- CSP nonce generation
- Security headers middleware
- Secure cookie configuration
"""

import base64
import hashlib
import ipaddress
import secrets
from typing import Dict, Any, List, TYPE_CHECKING

if TYPE_CHECKING:
    from flask import Flask, Response, g, request
else:
    try:
        from flask import Flask, Response, g, request
    except ImportError:
        Flask = None  # type: ignore
        Response = None  # type: ignore
        g = None  # type: ignore
        request = None  # type: ignore


def generate_csp_nonce() -> str:
    """
    Generate a cryptographically secure nonce for CSP.

    Returns:
        Base64-encoded 16-byte random nonce
    """
    return base64.b64encode(secrets.token_bytes(16)).decode("utf-8")


def get_csp_nonce() -> str:
    """
    Get or create CSP nonce for current request.
    Stores nonce in Flask's g object for reuse within same request.

    Returns:
        CSP nonce string
    """
    if not hasattr(g, "csp_nonce"):
        g.csp_nonce = generate_csp_nonce()
    return g.csp_nonce


def generate_sha256_hash(content: str) -> str:
    """
    Generate SHA256 hash of content for CSP.

    Args:
        content: Content to hash

    Returns:
        SHA256 hash in CSP format (e.g., 'sha256-...')
    """
    hash_bytes = hashlib.sha256(content.encode("utf-8")).digest()
    hash_b64 = base64.b64encode(hash_bytes).decode("utf-8")
    return f"'sha256-{hash_b64}'"


def register_script_hash(hash_value: str) -> None:
    """
    Register a script hash for the current request.

    Args:
        hash_value: SHA256 hash value (with or without 'sha256-' prefix)
    """
    if not hasattr(g, "csp_script_hashes"):
        g.csp_script_hashes = set()
    # Normalize hash format
    if hash_value.startswith("'sha256-"):
        g.csp_script_hashes.add(hash_value)
    elif hash_value.startswith("sha256-"):
        g.csp_script_hashes.add(f"'{hash_value}'")
    else:
        g.csp_script_hashes.add(f"'sha256-{hash_value}'")


def register_style_hash(hash_value: str) -> None:
    """
    Register a style hash for the current request.

    Args:
        hash_value: SHA256 hash value (with or without 'sha256-' prefix)
    """
    if not hasattr(g, "csp_style_hashes"):
        g.csp_style_hashes = set()
    # Normalize hash format
    if hash_value.startswith("'sha256-"):
        g.csp_style_hashes.add(hash_value)
    elif hash_value.startswith("sha256-"):
        g.csp_style_hashes.add(f"'{hash_value}'")
    else:
        g.csp_style_hashes.add(f"'sha256-{hash_value}'")


def get_registered_script_hashes() -> List[str]:
    """
    Get all registered script hashes for the current request.

    Returns:
        List of registered script hashes
    """
    return list(getattr(g, "csp_script_hashes", []))


def get_registered_style_hashes() -> List[str]:
    """
    Get all registered style hashes for the current request.

    Returns:
        List of registered style hashes
    """
    return list(getattr(g, "csp_style_hashes", []))


def build_csp_header(
    config: Dict[str, Any], nonce: str, allow_https_upgrades: bool = True
) -> str:
    """
    Build Content-Security-Policy header value.

    Args:
        config: Security configuration dictionary
        nonce: CSP nonce for inline scripts
        allow_https_upgrades: Whether to emit HTTPS upgrade directives

    Returns:
        CSP header value string
    """
    csp_config: Dict[str, Any] = config.get("content_security_policy", {})

    if not csp_config.get("enabled", True):
        return ""

    # Base directives
    directives: List[str] = []

    # default-src
    default_src: List[str] = csp_config.get("default_src", ["'self'"])
    directives.append(f"default-src {' '.join(default_src)}")

    # script-src - use nonce, no unsafe-inline, no unsafe-eval
    script_src: List[str] = csp_config.get("script_src", ["'self'"])
    script_sources: List[str] = list(script_src)
    script_sources.append(f"'nonce-{nonce}'")

    # Add dynamically registered script hashes
    for h in get_registered_script_hashes():
        if h not in script_sources:
            script_sources.append(h)

    # Add strict-dynamic for nonce-based scripts to load other scripts
    if csp_config.get("strict_dynamic", True):
        script_sources.append("'strict-dynamic'")
    directives.append(f"script-src {' '.join(script_sources)}")

    script_src_elem: List[str] = csp_config.get("script_src_elem", [])
    if script_src_elem:
        script_elem_sources: List[str] = list(script_src_elem)
        script_elem_sources.append(f"'nonce-{nonce}'")
        # Add dynamically registered script hashes
        for h in get_registered_script_hashes():
            if h not in script_elem_sources:
                script_elem_sources.append(h)
        if csp_config.get("strict_dynamic", True):
            script_elem_sources.append("'strict-dynamic'")
        directives.append(f"script-src-elem {' '.join(script_elem_sources)}")

    # script-src-attr - for inline event handlers like onclick
    script_src_attr: List[str] = csp_config.get("script_src_attr", [])
    if script_src_attr:
        directives.append(f"script-src-attr {' '.join(script_src_attr)}")

    # style-src
    style_src: List[str] = csp_config.get("style_src", ["'self'"])
    style_sources: List[str] = list(style_src)
    # Allow nonce for inline styles if needed
    if csp_config.get("style_nonce", False):
        style_sources.append(f"'nonce-{nonce}'")
    # Add dynamically registered style hashes
    for h in get_registered_style_hashes():
        if h not in style_sources:
            style_sources.append(h)
    directives.append(f"style-src {' '.join(style_sources)}")

    # style-src-elem - for inline <style> elements
    style_src_elem: List[str] = csp_config.get("style_src_elem", [])
    if style_src_elem:
        style_elem_sources: List[str] = list(style_src_elem)
        if csp_config.get("style_nonce", False):
            style_elem_sources.append(f"'nonce-{nonce}'")
        # Add dynamically registered style hashes
        for h in get_registered_style_hashes():
            if h not in style_elem_sources:
                style_elem_sources.append(h)
        directives.append(f"style-src-elem {' '.join(style_elem_sources)}")

    # style-src-attr - for inline style attributes
    style_src_attr: List[str] = csp_config.get("style_src_attr", [])
    if style_src_attr:
        directives.append(f"style-src-attr {' '.join(style_src_attr)}")

    # img-src
    img_src: List[str] = csp_config.get("img_src", ["'self'", "data:", "blob:"])
    directives.append(f"img-src {' '.join(img_src)}")

    # font-src
    font_src: List[str] = csp_config.get("font_src", ["'self'"])
    directives.append(f"font-src {' '.join(font_src)}")

    # connect-src - API and WebSocket connections
    connect_src: List[str] = csp_config.get("connect_src", ["'self'"])
    directives.append(f"connect-src {' '.join(connect_src)}")

    # media-src
    media_src: List[str] = csp_config.get("media_src", ["'self'", "blob:"])
    directives.append(f"media-src {' '.join(media_src)}")

    # object-src - disable plugins
    object_src: List[str] = csp_config.get("object_src", ["'none'"])
    directives.append(f"object-src {' '.join(object_src)}")

    # frame-src
    frame_src: List[str] = csp_config.get("frame_src", ["'none'"])
    directives.append(f"frame-src {' '.join(frame_src)}")

    # frame-ancestors - clickjacking protection
    frame_ancestors: List[str] = csp_config.get("frame_ancestors", ["'none'"])
    directives.append(f"frame-ancestors {' '.join(frame_ancestors)}")

    # base-uri
    base_uri: List[str] = csp_config.get("base_uri", ["'self'"])
    directives.append(f"base-uri {' '.join(base_uri)}")

    # form-action
    form_action: List[str] = csp_config.get("form_action", ["'self'"])
    directives.append(f"form-action {' '.join(form_action)}")

    # upgrade-insecure-requests
    if allow_https_upgrades and csp_config.get("upgrade_insecure_requests", True):
        directives.append("upgrade-insecure-requests")

    # block-all-mixed-content (deprecated but still useful for older browsers)
    if allow_https_upgrades and csp_config.get("block_mixed_content", True):
        directives.append("block-all-mixed-content")

    # report-uri
    report_uri = csp_config.get("report_uri")
    if report_uri:
        directives.append(f"report-uri {report_uri}")

    return "; ".join(directives)


def build_permissions_policy(config: Dict[str, Any]) -> str:
    """
    Build Permissions-Policy header value.

    Args:
        config: Security configuration dictionary

    Returns:
        Permissions-Policy header value string
    """
    pp_config: Dict[str, Any] = config.get("permissions_policy", {})

    if not pp_config.get("enabled", True):
        return ""

    policies: List[str] = []

    # Default restrictive policies (only standardized features)
    default_policies: Dict[str, str] = {
        "accelerometer": "()",
        "autoplay": "(self)",
        "camera": "(self)",  # Allow for QR scanning
        "display-capture": "()",
        "encrypted-media": "(self)",
        "fullscreen": "(self)",
        "geolocation": "()",
        "gyroscope": "()",
        "magnetometer": "()",
        "microphone": "(self)",  # Allow for voice chat
        "midi": "()",
        "payment": "()",
        "picture-in-picture": "(self)",
        "publickey-credentials-get": "()",
        "screen-wake-lock": "()",
        "usb": "()",
        "xr-spatial-tracking": "()",
    }

    # Merge with config overrides
    final_policies: Dict[str, str] = {
        **default_policies,
        **pp_config.get("policies", {}),
    }

    for feature, value in final_policies.items():
        policies.append(f"{feature}={value}")

    return ", ".join(policies)


def apply_security_headers(
    response: Response, config: Dict[str, Any], nonce: str
) -> Response:
    """
    Apply security headers to a response.

    Args:
        response: Flask response object
        config: Security configuration dictionary
        nonce: CSP nonce

    Returns:
        Modified response with security headers
    """
    security_config: Dict[str, Any] = config.get("security", {})
    request_host = request.host.split(":", 1)[0].strip("[]").lower()
    is_loopback_host = False
    try:
        is_loopback_host = ipaddress.ip_address(request_host).is_loopback
    except ValueError:
        is_loopback_host = request_host in {"localhost", "0.0.0.0"}  # nosec: B104

    request_is_secure = (
        request.is_secure or request.headers.get("X-Forwarded-Proto", "http") == "https"
    )
    allow_https_upgrades = request_is_secure and not is_loopback_host

    # Content-Security-Policy
    csp: str = build_csp_header(
        security_config, nonce, allow_https_upgrades=allow_https_upgrades
    )
    if csp:
        # Use Content-Security-Policy-Report-Only for testing
        if security_config.get("csp_report_only", False):
            response.headers["Content-Security-Policy-Report-Only"] = csp
        else:
            response.headers["Content-Security-Policy"] = csp

    # Strict-Transport-Security (HSTS)
    hsts_config: Dict[str, Any] = security_config.get("hsts", {})
    if allow_https_upgrades and hsts_config.get("enabled", True):
        max_age: int = hsts_config.get("max_age", 31536000)  # 1 year default
        hsts_value: str = f"max-age={max_age}"
        if hsts_config.get("include_subdomains", True):
            hsts_value += "; includeSubDomains"
        if hsts_config.get("preload", False):
            hsts_value += "; preload"
        response.headers["Strict-Transport-Security"] = hsts_value

    # X-Content-Type-Options
    if security_config.get("x_content_type_options", True):
        response.headers["X-Content-Type-Options"] = "nosniff"

    # X-Frame-Options (backup for CSP frame-ancestors)
    x_frame: str = security_config.get("x_frame_options", "DENY")
    if x_frame:
        response.headers["X-Frame-Options"] = x_frame

    # X-XSS-Protection (legacy, but still useful)
    if security_config.get("x_xss_protection", True):
        response.headers["X-XSS-Protection"] = "1; mode=block"

    # Referrer-Policy
    referrer_policy: str = security_config.get(
        "referrer_policy", "strict-origin-when-cross-origin"
    )
    if referrer_policy:
        response.headers["Referrer-Policy"] = referrer_policy

    # Permissions-Policy
    pp: str = build_permissions_policy(security_config)
    if pp:
        response.headers["Permissions-Policy"] = pp

    # Cross-Origin-Opener-Policy
    coop: str = security_config.get("cross_origin_opener_policy", "same-origin")
    if coop:
        response.headers["Cross-Origin-Opener-Policy"] = coop

    # Cross-Origin-Embedder-Policy
    coep: str = security_config.get("cross_origin_embedder_policy", "")
    if coep:
        response.headers["Cross-Origin-Embedder-Policy"] = coep

    # Cross-Origin-Resource-Policy
    corp: str = security_config.get("cross_origin_resource_policy", "same-origin")
    if corp:
        response.headers["Cross-Origin-Resource-Policy"] = corp

    # Cache-Control for sensitive pages
    if security_config.get("no_cache_sensitive", True):
        # Don't cache HTML pages by default
        if "text/html" in response.content_type:
            response.headers["Cache-Control"] = (
                "no-store, no-cache, must-revalidate, private"
            )
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"

    return response


def create_security_middleware(app: Flask, config: Dict[str, Any]) -> None:
    """
    Create and register security middleware for Flask app.

    Args:
        app: Flask application
        config: Security configuration dictionary
    """

    @app.after_request
    def add_security_headers(response: Response) -> Response:
        nonce: str = get_csp_nonce()
        return apply_security_headers(response, config, nonce)

    @app.context_processor
    def inject_csp_nonce() -> Dict[str, str]:
        """Make CSP nonce available in all templates."""
        return {"csp_nonce": get_csp_nonce()}


def get_default_security_config() -> Dict[str, Any]:
    """
    Get default security configuration.

    Returns:
        Default security configuration dictionary
    """
    return {
        "security": {
            "content_security_policy": {
                "enabled": True,
                "default_src": ["'self'"],
                "script_src": [
                    "'self'",
                    "https://cdn.jsdelivr.net",
                ],
                "script_src_elem": [
                    "'self'",
                    "https://cdn.jsdelivr.net",
                ],
                "script_src_attr": ["'none'"],
                "style_src": [
                    "'self'",
                    "https://fonts.googleapis.com",
                    "'unsafe-inline'",
                ],
                "style_src_elem": [
                    "'self'",
                    "https://fonts.googleapis.com",
                    "'unsafe-inline'",
                ],
                "style_src_attr": ["'unsafe-inline'"],
                "font_src": ["'self'", "https://fonts.gstatic.com"],
                "img_src": [
                    "'self'",
                    "data:",
                    "blob:",
                    "https:",
                    "https://cdn.jsdelivr.net",
                    "https://*.supabase.co",
                ],
                "connect_src": [
                    "'self'",
                    "wss:",
                    "https:",  # Broad fallback — production config.py uses specific origins
                    "https://*.supabase.co",
                ],
                "media_src": [
                    "'self'",
                    "blob:",
                    "data:",
                    "https://*.supabase.co",
                ],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": True,
                "block_mixed_content": True,
                "strict_dynamic": True,
                "style_nonce": False,
            },
            "hsts": {
                "enabled": True,
                "max_age": 31536000,  # 1 year
                "include_subdomains": True,
                "preload": False,  # Set to True after testing, requires HSTS preload submission
            },
            "x_content_type_options": True,
            "x_frame_options": "DENY",
            "x_xss_protection": True,
            "referrer_policy": "strict-origin-when-cross-origin",
            "cross_origin_opener_policy": "same-origin",
            "cross_origin_embedder_policy": "",  # Can break some features, leave empty by default
            "cross_origin_resource_policy": "same-origin",
            "no_cache_sensitive": True,
            "csp_report_only": False,  # Set to True to test CSP without blocking
            "permissions_policy": {
                "enabled": True,
                "policies": {},  # Override default policies here
            },
        },
        "cookies": {
            "secure": True,  # Set dynamically based on HTTPS
            "httponly": True,
            "samesite": "Lax",
            "session_lifetime": 604800,  # 7 days in seconds
        },
    }
