"""
Security utilities for PlexiChat client.

Provides:
- CSP nonce generation
- Security headers middleware
- Secure cookie configuration
"""

import secrets
import base64
from typing import Dict, Any, List
from flask import Flask, g, Response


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


def build_csp_header(config: Dict[str, Any], nonce: str) -> str:
    """
    Build Content-Security-Policy header value.

    Args:
        config: Security configuration dictionary
        nonce: CSP nonce for inline scripts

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
    
    # Cloudflare Rocket Loader hashes
    rocket_loader_hashes = [
        "'sha256-bgZYOLOh0sKh6Pgk+5oQZl3RKRqT3t+6dTqkU2b65jw='",
        "'sha256-hnWE3WofFW8UMWqQvZFihHR1sa+WpLGea+HmB2qeP4g='",
        "'sha256-3kWInKV1NWyyINbpKlWdC0o1uPOkJT7zHWYz9rcAZQI='",
        "'sha256-DpvQpqxMsQ9dxQmUBfh92+eS2vb2nzmYx2PUKwfAqxY='",
        "'sha256-XvgJG+4R71vk2ZPfa+0OPY3pNChhaO9uQYIemAZ/pKc='",
        "'sha256-EZdt3wP5XxIqTEBv6JTSzrGhY1TeDsJSqEDXZVx1n5c='",
        "'sha256-JexDxYSM1AOxTYcYs4zyAXVA2WPwl8QHCkX/2baj4V0='",
    ]
    for h in rocket_loader_hashes:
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
        for h in rocket_loader_hashes:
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
    directives.append(f"style-src {' '.join(style_sources)}")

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
    if csp_config.get("upgrade_insecure_requests", True):
        directives.append("upgrade-insecure-requests")

    # block-all-mixed-content (deprecated but still useful for older browsers)
    if csp_config.get("block_mixed_content", True):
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

    # Content-Security-Policy
    csp: str = build_csp_header(security_config, nonce)
    if csp:
        # Use Content-Security-Policy-Report-Only for testing
        if security_config.get("csp_report_only", False):
            response.headers["Content-Security-Policy-Report-Only"] = csp
        else:
            response.headers["Content-Security-Policy"] = csp

    # Strict-Transport-Security (HSTS)
    hsts_config: Dict[str, Any] = security_config.get("hsts", {})
    if hsts_config.get("enabled", True):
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
                    "'unsafe-inline'",
                    "'unsafe-hashes'",
                    "'sha256-snO4sWbJ/C32XmPprMK4fonpTxtrJ9aRK1qef4yC7/c='",
                    "'sha256-lltIRhk/0g7Dof8CuulN2ULWEuJBBl1nnxBZs7UkmSM='",
                    "'sha256-ZswfTY7H35rbv8WC7NXBoiC7WNu86vSzCDChNWwZZDM='",
                    "'sha256-pp9nrAUrjBXWTfHmU7BC5/6ZDyUxMYy3yhSuiylMYBQ='",
                    "'sha256-rHZk96nk0n5Oduz65oh1vVK6Lou5VcpB2Ow1KFVFtNc='",
                    "'sha256-DwR5+0dhRUAIBe5DwkC4O/ctvp/09urZj4xvXNwph2M='",
                    "'sha256-bdwWU0v7C3Ir9MNdr9EwwDeyV3yHJSfbT3kWMdBA6MQ='",
                    "'sha256-jUfOBBbQR2dc0Q6GX+knrWPekf01ZXBY98kEOzQ69F4='",
                    "'sha256-JWLfigN1vYP6l+E4fsZJ2h9mz7YxQLCrRzRWThQTmEs='",
                    "'sha256-RkBBp65C5Kp4JawgJxIJW++NenMVxOa57MRVV8xyBi4='",
                    "'sha256-XeSt4FOm4kXaSZ6Lvlcc2aB7svkrZPwT+zu/CId6MPs='",
                    "'sha256-sDV0CgkG64rFgRKM3uE+h6GmGQO19lt6DLPWJluoT7k='",
                    "'sha256-P45h72cBSiTNixfRvU8v6A8vzIrvqa7h72QMT7kli/k='",
                    "'sha256-AsZ8N0/ZcPota7QYp3KQKA2GPzK9M2Bg+LyEWUQ6LZk='",
                    "'sha256-AAN3jlRPYVzcqBT4CBthe/iH+/dgIuyMfi/woZwwAhA='",
                    "'sha256-qs5BickSJuXTvc74VqpY7oMI1QzsV1S7yvWU13u2ziA='",
                    "'sha256-0qIYul1BkoUerNTxrwAvlHNpTErgqDCr2oZdvJPtaoQ='",
                    "'sha256-QsG9tbgVozopxCWqL1TABxlfOOXPKky/kD1URrjlN9A='",
                    "'sha256-kZIljXGPP9qcN9FxUoUDCo94aDIK3Oe4Yr2+KjfGrOA='",
                ],
                "script_src_elem": [
                    "'self'",
                    "https://cdn.jsdelivr.net",
                    "'unsafe-inline'",
                    "'sha256-QsG9tbgVozopxCWqL1TABxlfOOXPKky/kD1URrjlN9A='",
                    "'sha256-kZIljXGPP9qcN9FxUoUDCo94aDIK3Oe4Yr2+KjfGrOA='",
                ],
                "script_src_attr": ["'unsafe-inline'"],
                "style_src": [
                    "'self'",
                    "https://fonts.googleapis.com",
                ],
                "style_src_attr": ["'unsafe-inline'"],
                "font_src": ["'self'", "https://fonts.gstatic.com"],
                "img_src": ["'self'", "data:", "blob:", "https:", "http:"],
                "connect_src": [
                    "'self'",
                    "wss:",
                    "ws:",
                    "https:",
                    "http:",
                ],  # Allow API connections
                "media_src": [
                    "'self'",
                    "blob:",
                    "data:",
                ],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": True,
                "block_mixed_content": True,
                "strict_dynamic": False,  # Disabled - we load external scripts directly via <script src>
                "style_nonce": False,  # Set to True to require nonce for inline styles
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
