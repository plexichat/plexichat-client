# Validator Utility

Re-exports the Validator from common-utils submodule.

## Usage

```python
from utils.validator import setup, validate

setup()
result = validate(user_input)
if result.is_valid:
    # Safe to use
```

See `common-utils/utils/validator/README.md` for full documentation.
