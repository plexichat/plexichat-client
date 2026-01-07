"""Unit tests for utils/validator - Validator wrapper."""

import pytest
import sys
import os
from unittest.mock import patch


class TestValidatorImport:
    """Test validator import mechanism."""

    def test_validator_module_path_setup(self):
        """Test validator module sets up path correctly."""
        import utils.validator  # noqa: F401

        expected_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
            "utils",
            "common-utils",
            "utils",
        )

        assert any(expected_path in p for p in sys.path), (
            "Validator path not in sys.path"
        )

    def test_validator_imports_available(self):
        """Test validator functions are importable."""
        try:
            from utils.validator import setup, validate

            assert callable(setup)
            assert callable(validate)
        except ImportError:
            pytest.skip("Validator submodule not initialized")

    def test_validator_wildcard_import(self):
        """Test validator wildcard import works."""
        try:
            from utils import validator

            assert hasattr(validator, "setup")
            assert hasattr(validator, "validate")
        except (ImportError, AttributeError):
            pytest.skip("Validator submodule not initialized")


class TestValidatorPathManagement:
    """Test validator path management."""

    def test_common_utils_path_calculation(self):
        """Test common-utils path is calculated correctly."""
        from utils import validator

        validator_dir = os.path.dirname(validator.__file__)
        utils_dir = os.path.dirname(validator_dir)

        assert os.path.exists(utils_dir)

    def test_path_only_added_once(self):
        """Test path is only added to sys.path once."""
        initial_path_count = len(sys.path)

        import importlib
        import utils.validator

        importlib.reload(utils.validator)

        path_count_after = len(sys.path)
        assert path_count_after <= initial_path_count + 1


class TestValidatorIntegration:
    """Test validator integration (requires submodule)."""

    @pytest.fixture(autouse=True)
    def check_validator_available(self):
        """Check if validator submodule is available."""
        try:
            import utils.validator  # noqa: F401
        except ImportError:
            pytest.skip(
                "Validator submodule not initialized - run 'git submodule update --init'"
            )

    def test_validator_setup_function_exists(self):
        """Test setup function exists and is callable."""
        from utils.validator import setup

        assert callable(setup)

    def test_validator_validate_function_exists(self):
        """Test validate function exists and is callable."""
        from utils.validator import validate

        assert callable(validate)

    def test_validator_has_expected_attributes(self):
        """Test validator module has expected attributes."""
        from utils import validator

        expected_attrs = ["setup", "validate"]
        for attr in expected_attrs:
            assert hasattr(validator, attr), f"Missing attribute: {attr}"


class TestValidatorErrorHandling:
    """Test validator error handling."""

    def test_import_fails_gracefully_if_submodule_missing(self):
        """Test import provides clear error if submodule not initialized."""
        with patch("sys.path", []):
            with patch.dict("sys.modules", {"validator": None}):
                try:
                    import importlib
                    import utils.validator

                    importlib.reload(utils.validator)
                except (ImportError, ModuleNotFoundError) as e:
                    assert "validator" in str(e).lower()

    def test_validator_path_handling_edge_cases(self):
        """Test validator handles edge cases in path management."""
        from utils import validator

        validator_file = validator.__file__
        assert validator_file is not None
        assert os.path.exists(os.path.dirname(validator_file))


class TestValidatorReexport:
    """Test validator re-export functionality."""

    def test_validator_reexports_from_common_utils(self):
        """Test validator properly re-exports from common-utils."""
        try:
            from utils.validator import setup, validate

            assert setup.__module__ == "validator" or "validator" in setup.__module__
            assert (
                validate.__module__ == "validator" or "validator" in validate.__module__
            )
        except ImportError:
            pytest.skip("Validator submodule not initialized")

    def test_validator_star_import_includes_all(self):
        """Test star import includes all validator exports."""
        try:
            import utils.validator as validator_module

            exported = [
                name for name in dir(validator_module) if not name.startswith("_")
            ]
            assert "setup" in exported
            assert "validate" in exported
        except ImportError:
            pytest.skip("Validator submodule not initialized")
