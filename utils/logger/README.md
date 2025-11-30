# Logger Utility

Re-exports the Logger from common-utils submodule.

## Usage

```python
from utils.logger import setup, info, debug, warning, error

setup(log_dir="logs")
info("Application started")
error("Something went wrong")
```

See `common-utils/utils/logger/README.md` for full documentation.
