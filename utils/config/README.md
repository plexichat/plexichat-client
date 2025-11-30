# Config Utility

Re-exports the ConfigLoader from common-utils submodule.

## Usage

```python
from utils.config import setup, get, set, reload

setup("config.yaml", defaults={"theme": "dark"})
theme = get("theme")
set("theme", "light")
```

See `common-utils/utils/config/README.md` for full documentation.
