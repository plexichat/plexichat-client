"""
Validator utility module - Zero-friction data validation.

Usage:
    # In main.py (optional setup for custom patterns)
    import utils.validator as validator
    validator.setup(allow_escaped=True)
    
    # In any other file (no setup needed - uses defaults)
    import utils.validator as validator
    result = validator.validate(user_input)
    if result.is_valid:
        # Process data
        pass
"""

from typing import List, Optional
from .core import Validator, ValidationResult

_validator_instance: Optional[Validator] = None
_setup_called = False


def setup(
    blocklist_patterns: Optional[List[str]] = None,
    escape_char: str = '"',
    allow_escaped: bool = True
):
    """Setup the validator with custom configuration."""
    global _validator_instance, _setup_called
    
    _validator_instance = Validator(
        blocklist_patterns=blocklist_patterns,
        escape_char=escape_char,
        allow_escaped=allow_escaped
    )
    _setup_called = True


def _get_validator() -> Validator:
    global _validator_instance, _setup_called
    
    if not _setup_called:
        _validator_instance = Validator()
        _setup_called = True
    
    assert _validator_instance is not None
    return _validator_instance


def validate(text: str) -> ValidationResult:
    """Validate input text against configured patterns."""
    return _get_validator().validate(text)


def add_pattern(pattern: str):
    """Add a new regex pattern to the blocklist."""
    _get_validator().add_pattern(pattern)


__all__ = ['Validator', 'ValidationResult', 'setup', 'validate', 'add_pattern']
