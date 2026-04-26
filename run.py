#!/usr/bin/env python3
"""Run Plexichat Web Client."""

import os
import sys
import importlib.util

# Add client directory to path
client_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, client_dir)


# Check for required dependencies before importing
def check_dependencies():
    """Check if required packages are installed."""
    missing = []
    if importlib.util.find_spec("flask") is None:
        missing.append("flask")
    if importlib.util.find_spec("dotenv") is None:
        missing.append("python-dotenv")

    if missing:
        print("Error: Missing required dependencies.")
        print(f"Please install them with: pip install {' '.join(missing)}")
        print("Or run: pip install -r requirements.txt")
        sys.exit(1)


check_dependencies()

from app import app  # noqa: E402
import config  # noqa: E402
from utils.version import setup as setup_version  # noqa: E402

# Setup version utility
setup_version(current_version=config.CLIENT_VERSION)  # type: ignore

# Global Version Definition
VERSION = config.CLIENT_VERSION

if __name__ == "__main__":
    # Get version string
    ver = config.CLIENT_VERSION
    client_line = f"Client: http://{config.HOST}:{config.PORT}"

    print(f"""
+==============================================================+
|                   Plexichat Web Client                       |
|                      Version {ver:<32}|
+==============================================================+
|  {client_line:<60}|
|  Configure server address in the login page                  |
+==============================================================+
    """)

    app.run(host=config.HOST, port=config.PORT, debug=config.DEBUG)
