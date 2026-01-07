"""Re-export version from common-utils submodule."""

import sys
import os

# Add common-utils/utils to path so we can import from there
_common_utils_utils_path: str = os.path.abspath(
    os.path.join(
        os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
        "common-utils",
        "utils",
    )
)
if _common_utils_utils_path not in sys.path:
    sys.path.insert(0, _common_utils_utils_path)

# Now import from the version package in common-utils/utils/version
from version import (  # noqa: E402
    Version,
    VersionStage,
    InvalidVersionError,
    setup,
    current,
    current_string,
    min_supported,
    parse,
    compare,
    is_client_compatible,
    to_dict,
    parse_version,
    compare_versions,
    is_compatible,
    format_version,
    increment_build,
    increment_minor,
    increment_major,
    change_stage,
)

__all__ = [
    "Version",
    "VersionStage",
    "InvalidVersionError",
    "setup",
    "current",
    "current_string",
    "min_supported",
    "parse",
    "compare",
    "is_client_compatible",
    "to_dict",
    "parse_version",
    "compare_versions",
    "is_compatible",
    "format_version",
    "increment_build",
    "increment_minor",
    "increment_major",
    "change_stage",
]
