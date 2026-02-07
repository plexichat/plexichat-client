# Utilities

Shared utility modules for the PlexiChat client.

## Structure

```
utils/
├── config/          # Configuration loader (wrapper)
├── logger/          # Logging utility (wrapper)
├── validator/       # Input validation (wrapper)
├── version/         # Version parsing (wrapper)
├── security.py      # Security utilities
└── __init__.py      # Package init
```

## Common Utils Submodule

The `common-utils/` directory is a git submodule in the project root containing shared utilities used across PlexiChat projects:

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

# Setup (once in app.py)
logger.setup(log_dir="logs", level="DEBUG")
config.setup(config_path="config.yaml")
validator.setup()
version.setup(current_version="a.1.0-35")

# Use anywhere
logger.info("Starting client...")
```

## Implementation

The subdirectories (`config/`, `logger/`, etc.) are Python packages that wrap and re-export the corresponding modules from `common-utils`. They handle the necessary `sys.path` adjustments to ensure the submodule can be imported correctly.

## Updating Submodule

```bash
# Update to latest
cd common-utils
git pull origin master
cd ..
git add common-utils
git commit -m "Update common-utils submodule"
```

## See Also

- [common-utils README](common-utils/README.md) - Full documentation
- [common-utils/writing_utils.md](common-utils/writing_utils.md) - Guidelines for adding utilities
