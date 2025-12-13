#!/usr/bin/env python3
"""Run the PlexiChat Web Client."""
import os
import sys

# Add client directory to path
client_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, client_dir)

# Add common-utils to path (append, not insert, to avoid shadowing local utils)
common_utils_path = os.path.join(client_dir, "utils", "common-utils")
if os.path.exists(common_utils_path) and common_utils_path not in sys.path:
    sys.path.append(common_utils_path)

# Check for required dependencies before importing
def check_dependencies():
    """Check if required packages are installed."""
    missing = []
    try:
        import flask
    except ImportError:
        missing.append("flask")
    try:
        import dotenv
    except ImportError:
        missing.append("python-dotenv")
    
    if missing:
        print("Error: Missing required dependencies.")
        print(f"Please install them with: pip install {' '.join(missing)}")
        print("Or run: pip install -r requirements.txt")
        sys.exit(1)

check_dependencies()

from app import app
import config

# Import and setup version utility (like main.py does)
import utils.version as version
version.setup(current_version=config.CLIENT_VERSION)

# Global Version Definition (matches main.py pattern)
VERSION = config.CLIENT_VERSION

if __name__ == "__main__":
    # Get version string from version utility
    ver = version.current_string()
    client_line = f"Client: http://{config.HOST}:{config.PORT}"
    
    print(f"""
+==============================================================+
|                   PlexiChat Web Client                       |
|                      Version {ver:<32}|
+==============================================================+
|  {client_line:<60}|
|  Configure server address in the login page                  |
+==============================================================+
    """)
    
    app.run(
        host=config.HOST,
        port=config.PORT,
        debug=config.DEBUG
    )
