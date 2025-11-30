"""Re-export config from common-utils submodule."""
import sys
import os

_common_utils_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "common-utils")
if _common_utils_path not in sys.path:
    sys.path.insert(0, _common_utils_path)

from utils.config import *
from utils.config import setup, get, set, reload
