#!/usr/bin/env python3
"""Run the PlexiChat Web Client."""
import os
import sys

# Add client directory to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app import app, socketio
import config

if __name__ == "__main__":
    print(f"""
╔══════════════════════════════════════════════════════════════╗
║                   PlexiChat Web Client                       ║
║                      Version {config.CLIENT_VERSION}                         ║
╠══════════════════════════════════════════════════════════════╣
║  Server: http://{config.HOST}:{config.PORT}                            ║
║  API:    {config.API_BASE_URL}                  ║
╚══════════════════════════════════════════════════════════════╝
    """)
    
    socketio.run(
        app,
        host=config.HOST,
        port=config.PORT,
        debug=config.DEBUG,
        use_reloader=False,
        allow_unsafe_werkzeug=True
    )
