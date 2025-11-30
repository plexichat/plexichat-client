"""Re-export logger from common-utils submodule."""
import sys
import os

_common_utils_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "common-utils")
if _common_utils_path not in sys.path:
    sys.path.insert(0, _common_utils_path)

from utils.logger import *
from utils.logger import setup, info, debug, warning, error, critical
