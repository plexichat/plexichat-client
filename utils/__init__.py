"""
Common utilities for PlexiChat Client.

This module provides access to utilities from the common-utils submodule.

Includes:
- Logger: Configurable logging with rotation and zipping
- Config: YAML/JSON configuration management
- Validator: Input validation against common vulnerabilities

Usage:
    import utils.logger as logger
    import utils.config as config
    import utils.validator as validator
"""

import sys
import os

# Add common-utils to path so imports work
_common_utils_path = os.path.join(os.path.dirname(__file__), "common-utils")
if _common_utils_path not in sys.path:
    sys.path.insert(0, _common_utils_path)
