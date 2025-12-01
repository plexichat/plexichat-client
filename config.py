"""Client configuration."""
import os
from dotenv import load_dotenv

load_dotenv()

# Client Configuration
CLIENT_VERSION = "a.1.0-1"

# Flask Configuration
SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-key-change-in-production")
HOST = os.getenv("CLIENT_HOST", "127.0.0.1")
PORT = int(os.getenv("CLIENT_PORT", "5000"))
DEBUG = os.getenv("DEBUG", "true").lower() == "true"

# Default server address (pre-filled in login page, can be changed by user)
DEFAULT_SERVER_ADDRESS = os.getenv("DEFAULT_SERVER_ADDRESS", "http://localhost:8000")
