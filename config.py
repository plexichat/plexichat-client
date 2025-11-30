"""Client configuration."""
import os
from dotenv import load_dotenv

load_dotenv()

# API Configuration
API_BASE_URL = os.getenv("API_BASE_URL", "http://localhost:8000/api/v1")
WS_GATEWAY_URL = os.getenv("WS_GATEWAY_URL", "ws://localhost:8000/gateway")

# Client Configuration
CLIENT_VERSION = "a.1.0-1"
CLIENT_NAME = "PlexiChat Web Client"
SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-key-change-in-production")

# Flask Configuration
HOST = os.getenv("CLIENT_HOST", "127.0.0.1")
PORT = int(os.getenv("CLIENT_PORT", "5000"))
DEBUG = os.getenv("DEBUG", "true").lower() == "true"

# Request timeout (seconds)
REQUEST_TIMEOUT = int(os.getenv("REQUEST_TIMEOUT", "10"))
