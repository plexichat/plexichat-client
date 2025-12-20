"""Pytest configuration for unit tests."""
import pytest
import sys
import os

# Add project root to path
project_root = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
if project_root not in sys.path:
    sys.path.insert(0, project_root)


@pytest.fixture(autouse=True)
def reset_flask_config():
    """Reset Flask app configuration between tests."""
    import app as flask_app
    
    original_config = flask_app.app.config.copy()
    yield
    
    flask_app.app.config.update(original_config)


@pytest.fixture(autouse=True)
def clean_env():
    """Clean environment variables between tests."""
    import os
    original_env = os.environ.copy()
    yield
    os.environ.clear()
    os.environ.update(original_env)
