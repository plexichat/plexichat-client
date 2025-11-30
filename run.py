#!/usr/bin/env python3
"""Run the PlexiChat Web Client."""
import os
import sys

# Add client directory to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app import app
import config

if __name__ == "__main__":
    print(f"""
╔══════════════════════════════════════════════════════════════╗
║                   PlexiChat Web Client                       ║
║                      Version {config.CLIENT_VERSION}                         ║
╠══════════════════════════════════════════════════════════════╣
║  Client: http://{config.HOST}:{config.PORT}                            ║
║  Configure server address in the login page                  ║
╚══════════════════════════════════════════════════════════════╝
    """)
    
    app.run(
        host=config.HOST,
        port=config.PORT,
        debug=config.DEBUG
    )
