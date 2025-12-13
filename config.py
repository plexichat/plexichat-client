"""Client configuration."""
import os
import sys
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
    _VERSION = "a.1.0-23"
    
    # Default configuration
    default_config = {
        "client": {
            "version": _VERSION,
            "host": "127.0.0.1",
            "port": 5000,
            "debug": True
        },
        "server": {
            "default_address": "http://localhost:8000"
        },
        "flask": {
            "secret_key": "dev-secret-key-change-in-production"
        }
    }
    
    config_util.setup(config_path=config_path, default_config=default_config)
    _config_loaded = True
except ImportError:
    _VERSION = "a.1.0-23"

# Client Configuration - single source of truth
CLIENT_VERSION = _VERSION if '_VERSION' in dir() else "a.1.0-19"

# Flask Configuration - use config system if available, fallback to env vars
if _config_loaded:
    SECRET_KEY = config_util.get("flask", {}).get("secret_key", os.getenv("SECRET_KEY", "dev-secret-key-change-in-production"))
    HOST = config_util.get("client", {}).get("host", os.getenv("CLIENT_HOST", "127.0.0.1"))
    PORT = int(config_util.get("client", {}).get("port", os.getenv("CLIENT_PORT", "5000")))
    DEBUG = config_util.get("client", {}).get("debug", os.getenv("DEBUG", "true").lower() == "true")
    DEFAULT_SERVER_ADDRESS = config_util.get("server", {}).get("default_address", os.getenv("DEFAULT_SERVER_ADDRESS", "http://localhost:8000"))
else:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-key-change-in-production")
    HOST = os.getenv("CLIENT_HOST", "127.0.0.1")
    PORT = int(os.getenv("CLIENT_PORT", "5000"))
    DEBUG = os.getenv("DEBUG", "true").lower() == "true"
    DEFAULT_SERVER_ADDRESS = os.getenv("DEFAULT_SERVER_ADDRESS", "http://localhost:8000")
