# Utilities

Shared utility wrappers for the PlexiChat client.

## Structure

```
utils/
├── config/          # Wrapper around common-utils config helpers
├── logger/          # Wrapper around common-utils logger helpers
├── validator/       # Wrapper around common-utils validator helpers
├── version/         # Wrapper around common-utils version helpers
├── security.py      # Client-specific security helpers
└── __init__.py      # Package init
```

## `common-utils` dependency

In the `plexichat-client` repository, `common-utils/` is a git submodule at the repository root. The wrappers in `utils/` add the submodule's `utils/` directory to `sys.path` and then re-export the shared helpers.

## Usage

```python
import utils.logger as logger
import utils.config as config
import utils.validator as validator
import utils.version as version

logger.setup(log_dir="logs", level="DEBUG")
config.setup(config_path="config.yaml")
validator.setup()
version.setup(current_version="a.1.0-45")
```

## Implementation note

These wrappers exist so the Flask client can import shared functionality through stable local module names while still sourcing the underlying implementation from `common-utils`.

## Updating the submodule

```bash
cd common-utils
git pull origin master
cd ..
git add common-utils
git commit -m "Update common-utils submodule"
```

## See also

- [common-utils README](../common-utils/README.md)
- [common-utils writing guide](../common-utils/writing_utils.md)
