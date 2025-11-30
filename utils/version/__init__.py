"""Re-export version from common-utils submodule."""
import sys
import os

_common_utils_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "common-utils")
if _common_utils_path not in sys.path:
    sys.path.insert(0, _common_utils_path)

from utils.version import *
from utils.version import setup, current, current_string, compare, parse
