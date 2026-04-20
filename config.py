"""Client configuration."""

import os
import secrets
import urllib.parse
from typing import Dict, Any, Optional
from dotenv import load_dotenv

load_dotenv()

# Client Configuration - single source of truth
CLIENT_VERSION: str = "a.1.0-51"


def _get_or_generate_secret_key() -> str:
    """
    Get secret key from env or generate a secure one.

    WARNING: Generated keys are not persistent across restarts!
    """
    # Try environment variable
    env_key: Optional[str] = os.getenv("SECRET_KEY")
    if env_key and env_key != "dev-secret-key-change-in-production":
        return env_key

    # Generate a secure random key (WARNING: not persistent!)
    import warnings

    warnings.warn(
        "No SECRET_KEY configured! Using randomly generated key. "
        "Sessions will be invalidated on restart. "
        "Set SECRET_KEY environment variable for production.",
        RuntimeWarning,
    )
    return secrets.token_hex(32)


# Flask Configuration
SECRET_KEY: str = _get_or_generate_secret_key()
HOST: str = os.getenv("CLIENT_HOST", "127.0.0.1")
PORT: int = int(os.getenv("CLIENT_PORT", "5000"))
DEBUG: bool = os.getenv("DEBUG", "false").lower() == "true"
DEFAULT_SERVER_ADDRESS: str = os.getenv(
    "DEFAULT_SERVER_ADDRESS", "https://api.plexichat.com"
)
ALLOW_PRIVATE_SERVER_ADDRESS: bool = (
    os.getenv("ALLOW_PRIVATE_SERVER_ADDRESS", "true" if DEBUG else "false").lower()
    == "true"
)
ALLOWED_SERVER_HOSTS: list[str] = [
    host.strip().lower()
    for host in os.getenv("ALLOWED_SERVER_HOSTS", "").split(",")
    if host.strip()
]
CLIENT_PUBLIC_ORIGIN: str = os.getenv("CLIENT_PUBLIC_ORIGIN", "").rstrip("/")


def _build_trusted_hosts() -> list[str]:
    hosts: list[str] = []
    if CLIENT_PUBLIC_ORIGIN:
        parsed = urllib.parse.urlparse(CLIENT_PUBLIC_ORIGIN)
        if parsed.hostname:
            hosts.append(parsed.hostname.lower())
    if DEBUG:
        hosts.extend(["127.0.0.1", "localhost"])
    return sorted(set(hosts))


TRUSTED_HOSTS: list[str] = _build_trusted_hosts()

# Hide server address field - useful for single-server deployments
HIDE_SERVER_ADDRESS_FIELD: bool = (
    os.getenv("HIDE_SERVER_ADDRESS_FIELD", "true").lower() == "true"
)

# OAuth Configuration - set to "true" to enable each provider
# Each provider requires corresponding credentials configured on the server
OAUTH_GOOGLE_ENABLED: bool = (
    os.getenv("OAUTH_GOOGLE_ENABLED", "false").lower() == "true"
)
OAUTH_GITHUB_ENABLED: bool = (
    os.getenv("OAUTH_GITHUB_ENABLED", "false").lower() == "true"
)
OAUTH_MICROSOFT_ENABLED: bool = (
    os.getenv("OAUTH_MICROSOFT_ENABLED", "false").lower() == "true"
)


def _get_origin(url: str) -> Optional[str]:
    """Return the normalized origin for a configured URL."""
    try:
        parsed = urllib.parse.urlparse(url)
    except Exception:
        return None

    if not parsed.scheme or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")


def _get_websocket_origin(url: str) -> Optional[str]:
    """Convert HTTP(S) origins to WS(S) origins for CSP allowlists."""
    origin = _get_origin(url)
    if not origin:
        return None
    if origin.startswith("https://"):
        return origin.replace("https://", "wss://", 1)
    if origin.startswith("http://"):
        return origin.replace("http://", "ws://", 1)
    return None


def _unique_sources(*groups: list[str]) -> list[str]:
    """Merge CSP source lists while preserving order."""
    merged: list[str] = []
    seen: set[str] = set()
    for group in groups:
        for source in group:
            if source and source not in seen:
                merged.append(source)
                seen.add(source)
    return merged


def _strip_script_exceptions(sources: list[str]) -> list[str]:
    """Prefer nonces over broad inline/hash-based script exceptions."""
    cleaned: list[str] = []
    for source in sources:
        if source in {"'unsafe-inline'", "'unsafe-hashes'"}:
            continue
        if source.startswith("'sha256-"):
            continue
        cleaned.append(source)
    return cleaned


def _build_img_sources() -> list[str]:
    default_origin = _get_origin(DEFAULT_SERVER_ADDRESS)
    # Include the API server origin for avatar/media URLs served from the API
    api_img = [default_origin] if default_origin else []
    dev_sources = ["http:"] if DEBUG else []
    return _unique_sources(
        [
            "'self'",
            "data:",
            "blob:",
            "https://cdn.jsdelivr.net",
            "https://*.supabase.co",
        ],
        api_img,
        dev_sources,
    )


def _build_connect_sources() -> list[str]:
    default_origin = _get_origin(DEFAULT_SERVER_ADDRESS)
    websocket_origin = _get_websocket_origin(DEFAULT_SERVER_ADDRESS)
    # Include the API server origin (both secure and insecure) so cross-origin
    # fetch/XHR to the API server is not blocked by CSP connect-src.
    api_origins = [
        source
        for source in [default_origin, websocket_origin]
        if source
    ]
    dev_sources = ["ws:", "http:"] if DEBUG else []
    return _unique_sources(
        ["'self'", "wss:", "https://*.supabase.co"],
        api_origins,
        dev_sources,
    )


def _build_media_sources() -> list[str]:
    default_origin = _get_origin(DEFAULT_SERVER_ADDRESS)
    # Include the API server origin for media URLs served from the API
    api_media = [default_origin] if default_origin else []
    dev_sources = ["http:"] if DEBUG else []
    return _unique_sources(
        ["'self'", "blob:", "data:", "https://*.supabase.co"],
        api_media,
        dev_sources,
    )


# Security configuration
SECURITY_CONFIG: Dict[str, Any] = {
    "content_security_policy": {
        "enabled": True,
        "default_src": ["'self'"],
        "script_src": [
            "'self'",
            "https://cdn.jsdelivr.net",
            "'sha256-bgZYOLOh0sKh6Pgk+5oQZl3RKRqT3t+6dTqkU2b65jw='",
            "'sha256-hnWE3WofFW8UMWqQvZFihHR1sa+WpLGea+HmB2qeP4g='",
            "'sha256-3kWInKV1NWyyINbpKlWdC0o1uPOkJT7zHWYz9rcAZQI='",
            "'sha256-DpvQpqxMsQ9dxQmUBfh92+eS2vb2nzmYx2PUKwfAqxY='",
            "'sha256-XvgJG+4R71vk2ZPfa+0OPY3pNChhaO9uQYIemAZ/pKc='",
            "'sha256-EZdt3wP5XxIqTEBv6JTSzrGhY1TeDsJSqEDXZVx1n5c='",
            "'sha256-zcwlIbEGNpJl+caMoJY5gMYAAs5F9r9yVo49g6OAHCI='",
            "'sha256-uNjdoToVZMmVVNPvhsO8X3T30baZwMz7Rr3jRcJpfuY='",
            "'sha256-ZswfTY7H35rbv8WC7NXBoiC7WNu86vSzCDChNWwZZDM='",
            "'sha256-1ZySxd6jaKjG3LDI6VJMgRg7+D5YmLCB+WRmrbUPWO8='",
            "'sha256-0eGV3fQu/0c8ZLSqf52cWOEfWuH8MuJNTmnTMKqpi24='",
            "'sha256-/53O0oCv6qZEC54BxpPl+8qw69ClsgwlDUMS3J0EE7k='",
            "'sha256-k+HKSGfBk6qZusJajc8evricZno2KL1X9vGwz+Rw1UU='",
            "'sha256-Y3kEl4TtPqyzEoB6yZLv3uPrz9Ob3TTRP53VfEAVXpg='",
            "'sha256-WuUOF18+b2taXMoiA5Tr81QpZ+9qtkK8QlyxwAMb2Mc='",
            "'sha256-7K85L+PG/BTszB8ukfbfCLZ+cZCrIMAM0cL+6j6B1B0='",
            "'sha256-8EM3G9f8109qJOampbPynPC82wqRuF3YlOtxL79FWXo='",
            "'sha256-MtvatrVuR0EH5bIeIq8Ki/juO4GMYHoTpLmkNDkEyyU='",
            "'sha256-pZs9F8cL9Bpv8ATA42hjmF1b/2KuBbhhVK6ylUZqsUY='",
            "'sha256-j5PyFbfHg8EY/pfbJyyt0Jry03CxakN5kDJvhMJp9/I='",
            "'sha256-w4k4mNercY8U2J3PbNbeUWe1TGPNPSxSixB//sqwyAc='",
            "'sha256-ywDsX8RbgNhvV94TFgESjPujkSK9woVM/XtavyK4fsE='",
            "'sha256-Ah2DXiAmspYwgO/MYAGZN4NlysOfIRZqBn9G8JmIZI4='",
            "'sha256-RkBBp65C5Kp4JawgJxIJW++NenMVxOa57MRVV8xyBi4='",
            "'sha256-XeSt4FOm4kXaSZ6Lvlcc2aB7svkrZPwT+zu/CId6MPs='",
            "'sha256-3Wfe0qZtQAK68eq4UJdeGnyf/XkzqupIWKCN56O/5W0='",
            "'sha256-/WzSWAicAugDjvXdruW0P9iWj4KAtPt9e1q7rhfZR+I='",
            "'sha256-hXlYoEsr1rfKyeIcE29+d1u6HY7QbFfELrrp2QwSDnM='",
            "'sha256-XtqYWfyX/YRFFY5uLsAOcHDvYjlodvgwD4lnlkMxBYM='",
            "'sha256-TEeofRPhJfPajNDGqWI2OkqazGlEKApYV6TEPdtRmQg='",
            "'sha256-R26f0OGUwVkKLj9ab66xWVGku6iwkd84GbXdSHIK/uU='",
            "'sha256-MCgTlnI8nwkpz7P95S4rKKDUrELKlHvpZOlg9pT3ZKY='",
            "'sha256-F1gok9LRFGDC1YWYldL8M1iFNkwRksevK4h1ExfAxnI='",
            "'sha256-kRcDH+qoeR/QqG4zOGiSjaLljtJrpkAwWUkDu1HF9lE='",
            "'sha256-pX3nK9bj29WEY2tzObJb32So7WpVwxuP6yGOUx6L9NI='",
            "'sha256-hRiDPTGaZJnaKFwI02zOWW/G1RpZWBhJxidN85U/j/4='",
            "'sha256-yJ6hP6lOB8Bd7f2e+OsUyST+UyVetV5gjH1Au4+ER3g='",
            "'sha256-4XekQv3ZUxpvM3C+9E9PtL9DLUmXkYFpi7Vkzc5McdI='",
            "'sha256-6b+pYUL/1+JLqn/9hW/k2W4kWLuTowkarBHNxS9Zxbs='",
            "'sha256-jNZ3AjCC9NKBITktBFVSIU5q/Ag+csr2bBgpIRG44gs='",
            "'sha256-sn2LW/V3QHA5lxCaj3+15vplwsjZWVsxM+OM7i/zG+g='",
            "'sha256-KaxXP3ZclzWhxe5Ts9zvjbmy1u5qTehNbeaOR78zA+I='",
            "'sha256-mU5rTar6rsBFi1uxMyLA4AdrConZACXx+GyrBxh9SMQ='",
            "'sha256-RiWSURsuaAWGP9b9zs1/UafoIDlT0pEh3Wt4TFeMHAs='",
            "'sha256-AX4dVKgAHLwpHT8XiN8oAXQQ650dPHnUUj3kB9pmUeE='",
            "'sha256-CqZNd4DEVqg7Lb+xkHNFkYM6FQbH1wosDPjsZ1Fo5+8='",
            "'sha256-w5hFbYiatFaPREPuL+IbvcguFFDwRMfcxXFeflmuamw='",
            "'sha256-/9RtAe0J1M7TYHFA1eseLKTxWzkfQAPiuPAHi/tVx2M='",
        ],
        "script_src_elem": [
            "'self'",
            "https://cdn.jsdelivr.net",
            "'sha256-bgZYOLOh0sKh6Pgk+5oQZl3RKRqT3t+6dTqkU2b65jw='",
            "'sha256-hnWE3WofFW8UMWqQvZFihHR1sa+WpLGea+HmB2qeP4g='",
            "'sha256-3kWInKV1NWyyINbpKlWdC0o1uPOkJT7zHWYz9rcAZQI='",
            "'sha256-DpvQpqxMsQ9dxQmUBfh92+eS2vb2nzmYx2PUKwfAqxY='",
            "'sha256-XvgJG+4R71vk2ZPfa+0OPY3pNChhaO9uQYIemAZ/pKc='",
            "'sha256-EZdt3wP5XxIqTEBv6JTSzrGhY1TeDsJSqEDXZVx1n5c='",
            "'sha256-zcwlIbEGNpJl+caMoJY5gMYAAs5F9r9yVo49g6OAHCI='",
            "'sha256-uNjdoToVZMmVVNPvhsO8X3T30baZwMz7Rr3jRcJpfuY='",
            "'sha256-ZswfTY7H35rbv8WC7NXBoiC7WNu86vSzCDChNWwZZDM='",
            "'sha256-1ZySxd6jaKjG3LDI6VJMgRg7+D5YmLCB+WRmrbUPWO8='",
            "'sha256-0eGV3fQu/0c8ZLSqf52cWOEfWuH8MuJNTmnTMKqpi24='",
            "'sha256-/53O0oCv6qZEC54BxpPl+8qw69ClsgwlDUMS3J0EE7k='",
            "'sha256-k+HKSGfBk6qZusJajc8evricZno2KL1X9vGwz+Rw1UU='",
            "'sha256-Y3kEl4TtPqyzEoB6yZLv3uPrz9Ob3TTRP53VfEAVXpg='",
            "'sha256-WuUOF18+b2taXMoiA5Tr81QpZ+9qtkK8QlyxwAMb2Mc='",
            "'sha256-7K85L+PG/BTszB8ukfbfCLZ+cZCrIMAM0cL+6j6B1B0='",
            "'sha256-8EM3G9f8109qJOampbPynPC82wqRuF3YlOtxL79FWXo='",
            "'sha256-MtvatrVuR0EH5bIeIq8Ki/juO4GMYHoTpLmkNDkEyyU='",
            "'sha256-pZs9F8cL9Bpv8ATA42hjmF1b/2KuBbhhVK6ylUZqsUY='",
            "'sha256-j5PyFbfHg8EY/pfbJyyt0Jry03CxakN5kDJvhMJp9/I='",
            "'sha256-w4k4mNercY8U2J3PbNbeUWe1TGPNPSxSixB//sqwyAc='",
            "'sha256-ywDsX8RbgNhvV94TFgESjPujkSK9woVM/XtavyK4fsE='",
            "'sha256-Ah2DXiAmspYwgO/MYAGZN4NlysOfIRZqBn9G8JmIZI4='",
            "'sha256-RkBBp65C5Kp4JawgJxIJW++NenMVxOa57MRVV8xyBi4='",
            "'sha256-XeSt4FOm4kXaSZ6Lvlcc2aB7svkrZPwT+zu/CId6MPs='",
            "'sha256-3Wfe0qZtQAK68eq4UJdeGnyf/XkzqupIWKCN56O/5W0='",
            "'sha256-/WzSWAicAugDjvXdruW0P9iWj4KAtPt9e1q7rhfZR+I='",
            "'sha256-hXlYoEsr1rfKyeIcE29+d1u6HY7QbFfELrrp2QwSDnM='",
            "'sha256-XtqYWfyX/YRFFY5uLsAOcHDvYjlodvgwD4lnlkMxBYM='",
            "'sha256-TEeofRPhJfPajNDGqWI2OkqazGlEKApYV6TEPdtRmQg='",
            "'sha256-R26f0OGUwVkKLj9ab66xWVGku6iwkd84GbXdSHIK/uU='",
            "'sha256-MCgTlnI8nwkpz7P95S4rKKDUrELKlHvpZOlg9pT3ZKY='",
            "'sha256-F1gok9LRFGDC1YWYldL8M1iFNkwRksevK4h1ExfAxnI='",
            "'sha256-kRcDH+qoeR/QqG4zOGiSjaLljtJrpkAwWUkDu1HF9lE='",
            "'sha256-pX3nK9bj29WEY2tzObJb32So7WpVwxuP6yGOUx6L9NI='",
            "'sha256-hRiDPTGaZJnaKFwI02zOWW/G1RpZWBhJxidN85U/j/4='",
            "'sha256-yJ6hP6lOB8Bd7f2e+OsUyST+UyVetV5gjH1Au4+ER3g='",
            "'sha256-4XekQv3ZUxpvM3C+9E9PtL9DLUmXkYFpi7Vkzc5McdI='",
            "'sha256-6b+pYUL/1+JLqn/9hW/k2W4kWLuTowkarBHNxS9Zxbs='",
            "'sha256-jNZ3AjCC9NKBITktBFVSIU5q/Ag+csr2bBgpIRG44gs='",
            "'sha256-sn2LW/V3QHA5lxCaj3+15vplwsjZWVsxM+OM7i/zG+g='",
            "'sha256-KaxXP3ZclzWhxe5Ts9zvjbmy1u5qTehNbeaOR78zA+I='",
            "'sha256-mU5rTar6rsBFi1uxMyLA4AdrConZACXx+GyrBxh9SMQ='",
            "'sha256-RiWSURsuaAWGP9b9zs1/UafoIDlT0pEh3Wt4TFeMHAs='",
            "'sha256-AX4dVKgAHLwpHT8XiN8oAXQQ650dPHnUUj3kB9pmUeE='",
            "'sha256-CqZNd4DEVqg7Lb+xkHNFkYM6FQbH1wosDPjsZ1Fo5+8='",
            "'sha256-w5hFbYiatFaPREPuL+IbvcguFFDwRMfcxXFeflmuamw='",
            "'sha256-/9RtAe0J1M7TYHFA1eseLKTxWzkfQAPiuPAHi/tVx2M='",
        ],
        "script_src_attr": ["'none'"],
        "style_src": ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
        "style_src_elem": ["'self'", "https://fonts.googleapis.com"],
        "font_src": ["'self'", "https://fonts.gstatic.com"],
        "img_src": [
            "'self'",
            "data:",
            "blob:",
            "https:",
            "http:",
            "https://cdn.jsdelivr.net",
            "https://*.supabase.co",
        ],
        "connect_src": [
            "'self'",
            "wss:",
            "ws:",
            "https:",
            "http:",
            "https://*.supabase.co",
        ],
        "media_src": [
            "'self'",
            "blob:",
            "data:",
            "https:",
            "http:",
            "https://*.supabase.co",
        ],
        "object_src": ["'none'"],
        "frame_src": [
            "'self'",
            "blob:",
            "https://*.supabase.co",
        ],
        "frame_ancestors": ["'none'"],
        "base_uri": ["'self'"],
        "form_action": ["'self'"],
        "upgrade_insecure_requests": True,
        "block_mixed_content": False,
        "strict_dynamic": True,
        "style_nonce": True,
        "report_uri": f"{DEFAULT_SERVER_ADDRESS}/api/v1/telemetry/csp-report",
    },
    "hsts": {
        "enabled": True,
        "max_age": 31536000,
        "include_subdomains": True,
        "preload": False,
    },
    "x_content_type_options": True,
    "x_frame_options": "DENY",
    "x_xss_protection": True,
    "referrer_policy": "strict-origin-when-cross-origin",
    "cross_origin_opener_policy": "same-origin",
    "cross_origin_embedder_policy": "",
    "cross_origin_resource_policy": "same-origin",
    "no_cache_sensitive": True,
    "csp_report_only": DEBUG,
    "permissions_policy": {"enabled": False, "policies": {}},
}

_csp = SECURITY_CONFIG["content_security_policy"]
_csp["script_src"] = _strip_script_exceptions(_csp["script_src"])
_csp["script_src_elem"] = _strip_script_exceptions(_csp["script_src_elem"])
_csp["script_src_attr"] = ["'none'"]
_csp["style_src"] = [
    source for source in _csp["style_src"] if source != "'unsafe-inline'"
]
_csp["style_src_elem"] = [
    source for source in _csp.get("style_src_elem", [])
    if source != "'unsafe-inline'"
]
_csp["style_src_attr"] = ["'unsafe-inline'"]
_csp["img_src"] = _build_img_sources()
_csp["connect_src"] = _build_connect_sources()
_csp["media_src"] = _build_media_sources()
_csp["upgrade_insecure_requests"] = bool(CLIENT_PUBLIC_ORIGIN.startswith("https://"))
_csp["block_mixed_content"] = not DEBUG and not DEFAULT_SERVER_ADDRESS.startswith(
    "http://"
)
# Always enable HSTS in production (when DEBUG is False)
SECURITY_CONFIG["hsts"]["enabled"] = not DEBUG

COOKIE_CONFIG: Dict[str, Any] = {
    "secure": True,
    "httponly": True,
    "samesite": "Lax",
    "session_lifetime": 604800,
}
