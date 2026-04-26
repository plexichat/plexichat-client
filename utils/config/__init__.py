"""Re-export config from common-utils submodule."""
import sys
import os

# Add common-utils/utils to path so we can import from there
_common_utils_utils_path: str = os.path.abspath(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "common-utils", "utils"))
if _common_utils_utils_path not in sys.path:
    sys.path.insert(0, _common_utils_utils_path)

# Now import from the config package in common-utils/utils/config
from utils.config import (  # noqa: E402
    ConfigLoader,
    MalformedConfigAction,
    setup,
    get,
    set,
    get_all,
)

__all__ = ["ConfigLoader", "MalformedConfigAction", "setup", "get", "set", "get_all"]
