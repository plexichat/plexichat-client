# Utilities

Shared utility modules for the PlexiChat client.

## Structure

```
utils/
├── common-utils/    # Git submodule - shared utilities
├── config/          # Configuration loader (symlink)
├── logger/          # Logging utility (symlink)
├── validator/       # Input validation (symlink)
├── version/         # Version parsing (symlink)
└── __init__.py      # Package init
```

## Common Utils Submodule

The `common-utils/` directory is a git submodule containing shared utilities used across PlexiChat projects:

- **Logger** - Configurable logging with rotation and zipping
- **Config** - YAML/JSON configuration loader
- **Validator** - Input validation (SQL injection, XSS protection)
- **Version** - Stage-based version parsing (`a.1.0-28`)

## Usage

```python
# Import utilities
import utils.logger as logger
import utils.config as config
import utils.validator as validator
import utils.version as version

# Setup (once in main.py)
logger.setup(log_dir="logs", level="DEBUG")
config.setup(config_path="config.yaml")
validator.setup()
version.setup(current_version="a.1.0-28")

# Use anywhere
logger.info("Starting client...")
api_url = config.get("api.base_url")
```

## Symlinks

The subdirectories (`config/`, `logger/`, etc.) are symlinks to the corresponding directories in `common-utils/`. This allows importing as:

```python
import utils.logger as logger
```

Instead of:

```python
import utils.common_utils.utils.logger as logger
```

## Updating Submodule

```bash
# Update to latest
cd utils/common-utils
git pull origin master
cd ../..
git add utils/common-utils
git commit -m "Update common-utils submodule"
```

## See Also

- [common-utils README](common-utils/README.md) - Full documentation
- [common-utils/writing_utils.md](common-utils/writing_utils.md) - Guidelines for adding utilities
