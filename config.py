"""Client configuration."""
import os
import sys
import secrets
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# Setup common-utils path
project_root = os.path.abspath(os.path.dirname(__file__))
common_utils_path = os.path.join(project_root, "utils", "common-utils")
if common_utils_path not in sys.path:
    sys.path.insert(0, common_utils_path)

# Try to use common-utils config system
_config_loaded = False
try:
    import utils.config as config_util
    
    # Config paths to try
    config_paths = [
        os.path.join(project_root, "config", "config.yaml"),
        Path.home() / ".plexichat-client" / "config" / "config.yaml"
    ]
    
    config_path = None
    for cp in config_paths:
        if os.path.exists(cp):
            config_path = str(cp)
            break
    
    if not config_path:
        config_path = str(config_paths[0])
    
    # Version defined once - single source of truth
    _VERSION = "a.1.0-28"
    
    # Default configuration
    default_config = {
        "client": {
            "version": _VERSION,
            "host": "127.0.0.1",
            "port": 5000,
            "debug": False  # Default to False for security
        },
        "server": {
            "default_address": "http://localhost:8000"
        },
        "flask": {
            # Generate a random secret key if not configured
            # IMPORTANT: Set a persistent secret_key in config.yaml for production!
            "secret_key": None  # Will be generated if not set
        },
        "security": {
            "content_security_policy": {
                "enabled": True,
                "default_src": ["'self'"],
                "script_src": ["'self'", "https://cdn.jsdelivr.net"],
                "style_src": ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
                "font_src": ["'self'", "https://fonts.gstatic.com"],
                "img_src": ["'self'", "data:", "blob:", "https:", "http:", "https://api.qrserver.com"],
                "connect_src": ["'self'", "wss:", "ws:", "https:", "http:"],
                "media_src": ["'self'", "blob:", "data:"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": True,
                "block_mixed_content": True,
                "strict_dynamic": False,
                "style_nonce": False
            },
            "hsts": {
                "enabled": True,
                "max_age": 31536000,
                "include_subdomains": True,
                "preload": False
            },
            "x_content_type_options": True,
            "x_frame_options": "DENY",
            "x_xss_protection": True,
            "referrer_policy": "strict-origin-when-cross-origin",
            "cross_origin_opener_policy": "same-origin",
            "cross_origin_embedder_policy": "",
            "cross_origin_resource_policy": "same-origin",
            "no_cache_sensitive": True,
            "csp_report_only": False,
            "permissions_policy": {
                "enabled": True,
                "policies": {}
            }
        },
        "cookies": {
            "secure": True,
            "httponly": True,
            "samesite": "Lax",
            "session_lifetime": 604800
        }
    }
    
    config_util.setup(config_path=config_path, default_config=default_config)
    _config_loaded = True
except ImportError:
    _VERSION = "a.1.0-28"

# Client Configuration - single source of truth
CLIENT_VERSION = _VERSION if '_VERSION' in dir() else "a.1.0-28"


def _get_or_generate_secret_key() -> str:
    """
    Get secret key from config/env or generate a secure one.
    
    WARNING: Generated keys are not persistent across restarts!
    For production, always set a persistent secret_key in config.yaml
    """
    # Try environment variable first
    env_key = os.getenv("SECRET_KEY")
    if env_key and env_key != "dev-secret-key-change-in-production":
        return env_key
    
    # Try config file
    if _config_loaded:
        config_key = config_util.get("flask", {}).get("secret_key")
        if config_key and config_key != "dev-secret-key-change-in-production":
            return config_key
    
    # Generate a secure random key (WARNING: not persistent!)
    import warnings
    warnings.warn(
        "No SECRET_KEY configured! Using randomly generated key. "
        "Sessions will be invalidated on restart. "
        "Set flask.secret_key in config.yaml for production.",
        RuntimeWarning
    )
    return secrets.token_hex(32)


# Flask Configuration - use config system if available, fallback to env vars
if _config_loaded:
    SECRET_KEY = _get_or_generate_secret_key()
    HOST = config_util.get("client", {}).get("host", os.getenv("CLIENT_HOST", "127.0.0.1"))
    PORT = int(config_util.get("client", {}).get("port", os.getenv("CLIENT_PORT", "5000")))
    DEBUG = config_util.get("client", {}).get("debug", os.getenv("DEBUG", "false").lower() == "true")
    DEFAULT_SERVER_ADDRESS = config_util.get("server", {}).get("default_address", os.getenv("DEFAULT_SERVER_ADDRESS", "http://localhost:8000"))
    
    # Security configuration
    SECURITY_CONFIG = config_util.get("security", default_config["security"])
    COOKIE_CONFIG = config_util.get("cookies", default_config["cookies"])
else:
    SECRET_KEY = _get_or_generate_secret_key()
    HOST = os.getenv("CLIENT_HOST", "127.0.0.1")
    PORT = int(os.getenv("CLIENT_PORT", "5000"))
    DEBUG = os.getenv("DEBUG", "false").lower() == "true"
    DEFAULT_SERVER_ADDRESS = os.getenv("DEFAULT_SERVER_ADDRESS", "http://localhost:8000")
    
    # Default security configuration when config system unavailable
    SECURITY_CONFIG = {
        "content_security_policy": {
            "enabled": True,
            "default_src": ["'self'"],
            "script_src": ["'self'", "https://cdn.jsdelivr.net"],
            "style_src": ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
            "font_src": ["'self'", "https://fonts.gstatic.com"],
            "img_src": ["'self'", "data:", "blob:", "https:", "http:", "https://api.qrserver.com", "https://cdn.jsdelivr.net"],
            "connect_src": ["'self'", "wss:", "ws:", "https:", "http:"],
            "media_src": ["'self'", "blob:", "data:"],
            "object_src": ["'none'"],
            "frame_src": ["'none'"],
            "frame_ancestors": ["'none'"],
            "base_uri": ["'self'"],
            "form_action": ["'self'"],
            "upgrade_insecure_requests": True,
            "block_mixed_content": True,
            "strict_dynamic": False,
            "style_nonce": False
        },
        "hsts": {
            "enabled": True,
            "max_age": 31536000,
            "include_subdomains": True,
            "preload": False
        },
        "x_content_type_options": True,
        "x_frame_options": "DENY",
        "x_xss_protection": True,
        "referrer_policy": "strict-origin-when-cross-origin",
        "cross_origin_opener_policy": "same-origin",
        "cross_origin_embedder_policy": "",
        "cross_origin_resource_policy": "same-origin",
        "no_cache_sensitive": True,
        "csp_report_only": False,
        "permissions_policy": {
            "enabled": True,
            "policies": {}
        }
    }
    COOKIE_CONFIG = {
        "secure": True,
        "httponly": True,
        "samesite": "Lax",
        "session_lifetime": 604800
    }
