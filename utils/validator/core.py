import re
from typing import List, Optional
from dataclasses import dataclass


@dataclass
class ValidationResult:
    is_valid: bool
    sanitized_value: Optional[str] = None
    error_message: Optional[str] = None


class Validator:
    """A utility for validating and sanitizing text data against common vulnerabilities."""
    
    def __init__(
        self,
        blocklist_patterns: Optional[List[str]] = None,
        escape_char: str = '"',
        allow_escaped: bool = True
    ):
        self.blocklist_patterns = blocklist_patterns or [
            r"DROP\s+TABLE",
            r"DELETE\s+FROM",
            r"SELECT\s+.*\s+FROM",
            r"INSERT\s+INTO",
            r"<script>",
            r"javascript:",
        ]
        self.compiled_patterns = [re.compile(p, re.IGNORECASE) for p in self.blocklist_patterns]
        self.escape_char = escape_char
        self.allow_escaped = allow_escaped

    def validate(self, text: str) -> ValidationResult:
        """Validates the input text."""
        if not text:
            return ValidationResult(True, text)

        for pattern in self.compiled_patterns:
            match = pattern.search(text)
            if match:
                if self.allow_escaped:
                    if text.startswith(self.escape_char) and text.endswith(self.escape_char):
                        return ValidationResult(True, text)
                    else:
                        return ValidationResult(False, None, f"Detected blocked pattern: {pattern.pattern}")
                else:
                    return ValidationResult(False, None, f"Detected blocked pattern: {pattern.pattern}")

        return ValidationResult(True, text)

    def add_pattern(self, pattern: str):
        """Adds a new regex pattern to the blocklist."""
        self.compiled_patterns.append(re.compile(pattern, re.IGNORECASE))
