# Version Utility

Re-exports the Version utilities from common-utils submodule.

## Usage

```python
from utils.version import setup, current, current_string, compare, parse

setup("a.1.0-1")
print(current_string())  # "a.1.0-1"
```

See `common-utils/utils/version/README.md` for full documentation.
