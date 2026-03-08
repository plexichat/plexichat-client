"""Unit tests for the local config.py - Configuration management."""

import importlib.util
import os
from pathlib import Path
import warnings
from unittest.mock import patch


CONFIG_PATH = Path(__file__).resolve().parents[2] / "config.py"


def load_local_config(env_overrides=None):
    """Load plexichat-client/config.py directly to avoid name collisions."""
    env_overrides = env_overrides or {}
    spec = importlib.util.spec_from_file_location(
        "plexichat_client_config_test", CONFIG_PATH
    )
    module = importlib.util.module_from_spec(spec)
    assert spec is not None and spec.loader is not None
    with patch.dict(os.environ, env_overrides, clear=False):
        spec.loader.exec_module(module)
    return module


config = load_local_config()


def reload_config_with_env(env_overrides):
    """Reload plexichat-client/config.py while env overrides are active."""
    return load_local_config(env_overrides)


class TestSecretKeyGeneration:
    """Test secret key generation and retrieval."""

    def test_get_or_generate_secret_key_from_env(self):
        """Test secret key is retrieved from environment."""
        reloaded_config = reload_config_with_env({"SECRET_KEY": "test-secret-from-env"})
        assert reloaded_config.SECRET_KEY == "test-secret-from-env"

    def test_get_or_generate_secret_key_ignores_dev_default(self):
        """Test secret key ignores dev default value."""
        with patch.dict(
            os.environ, {"SECRET_KEY": "dev-secret-key-change-in-production"}
        ):
            with warnings.catch_warnings(record=True) as w:
                warnings.simplefilter("always")
                key = config._get_or_generate_secret_key()
                assert key != "dev-secret-key-change-in-production"
                assert len(w) == 1
                assert issubclass(w[0].category, RuntimeWarning)

    def test_get_or_generate_secret_key_generates_when_missing(self):
        """Test secret key is generated when not in environment."""
        with patch.dict(os.environ, {}, clear=True):
            with warnings.catch_warnings(record=True) as w:
                warnings.simplefilter("always")
                key = config._get_or_generate_secret_key()
                assert len(key) == 64  # 32 bytes = 64 hex chars
                assert len(w) == 1
                assert issubclass(w[0].category, RuntimeWarning)
                assert "SECRET_KEY" in str(w[0].message)

    def test_generated_secret_key_is_secure(self):
        """Test generated secret key is cryptographically secure."""
        with patch.dict(os.environ, {}, clear=True):
            with warnings.catch_warnings(record=True):
                warnings.simplefilter("always")
                key1 = config._get_or_generate_secret_key()
                key2 = config._get_or_generate_secret_key()
                assert key1 != key2  # Should be different each time
                assert len(key1) == 64
                assert len(key2) == 64


class TestBasicConfiguration:
    """Test basic configuration values."""

    def test_client_version_exists(self):
        """Test CLIENT_VERSION is defined."""
        assert hasattr(config, "CLIENT_VERSION")
        assert isinstance(config.CLIENT_VERSION, str)
        assert len(config.CLIENT_VERSION) > 0

    def test_client_version_format(self):
        """Test CLIENT_VERSION follows expected format."""
        version = config.CLIENT_VERSION
        assert (
            version.startswith("a.")
            or version.startswith("b.")
            or version.startswith("v.")
        )

    def test_host_configuration(self):
        """Test HOST configuration."""
        reloaded_config = reload_config_with_env({"CLIENT_HOST": "0.0.0.0"})
        assert reloaded_config.HOST == "0.0.0.0"

    def test_host_default_value(self):
        """Test HOST has default value."""
        assert hasattr(config, "HOST")
        assert config.HOST in ["127.0.0.1", "0.0.0.0", "localhost"]

    def test_port_configuration(self):
        """Test PORT configuration."""
        reloaded_config = reload_config_with_env({"CLIENT_PORT": "8080"})
        assert reloaded_config.PORT == 8080

    def test_port_is_integer(self):
        """Test PORT is an integer."""
        assert isinstance(config.PORT, int)
        assert 1 <= config.PORT <= 65535

    def test_debug_configuration(self):
        """Test DEBUG configuration."""
        assert reload_config_with_env({"DEBUG": "true"}).DEBUG is True
        assert reload_config_with_env({"DEBUG": "false"}).DEBUG is False

    def test_client_public_origin_strips_trailing_slash(self):
        """Test CLIENT_PUBLIC_ORIGIN is normalized."""
        reloaded_config = reload_config_with_env(
            {"CLIENT_PUBLIC_ORIGIN": "https://chat.example.com/"}
        )
        assert reloaded_config.CLIENT_PUBLIC_ORIGIN == "https://chat.example.com"

    def test_trusted_hosts_use_client_public_origin_hostname(self):
        """Test TRUSTED_HOSTS derives from CLIENT_PUBLIC_ORIGIN."""
        reloaded_config = reload_config_with_env(
            {"CLIENT_PUBLIC_ORIGIN": "https://chat.example.com"}
        )
        assert reloaded_config.TRUSTED_HOSTS == ["chat.example.com"]

    def test_trusted_hosts_include_local_debug_hosts(self):
        """Test TRUSTED_HOSTS includes localhost entries in debug mode."""
        reloaded_config = reload_config_with_env({"DEBUG": "true"})
        assert "127.0.0.1" in reloaded_config.TRUSTED_HOSTS
        assert "localhost" in reloaded_config.TRUSTED_HOSTS

    def test_debug_is_boolean(self):
        """Test DEBUG is a boolean."""
        assert isinstance(config.DEBUG, bool)

    def test_default_server_address_configuration(self):
        """Test DEFAULT_SERVER_ADDRESS configuration."""
        reloaded_config = reload_config_with_env(
            {"DEFAULT_SERVER_ADDRESS": "https://example.com:9000"}
        )
        assert reloaded_config.DEFAULT_SERVER_ADDRESS == "https://example.com:9000"

    def test_default_server_address_exists(self):
        """Test DEFAULT_SERVER_ADDRESS is defined."""
        assert hasattr(config, "DEFAULT_SERVER_ADDRESS")
        assert isinstance(config.DEFAULT_SERVER_ADDRESS, str)
        assert config.DEFAULT_SERVER_ADDRESS.startswith("http")


class TestSecurityConfiguration:
    """Test security configuration."""

    def test_security_config_exists(self):
        """Test SECURITY_CONFIG is defined."""
        assert hasattr(config, "SECURITY_CONFIG")
        assert isinstance(config.SECURITY_CONFIG, dict)

    def test_csp_configuration(self):
        """Test Content Security Policy configuration."""
        csp = config.SECURITY_CONFIG["content_security_policy"]
        assert csp["enabled"] is True
        assert "default_src" in csp
        assert "script_src" in csp
        assert "style_src" in csp
        assert "img_src" in csp
        assert "connect_src" in csp

    def test_csp_default_src_is_restrictive(self):
        """Test CSP default-src is restrictive."""
        default_src = config.SECURITY_CONFIG["content_security_policy"]["default_src"]
        assert "'self'" in default_src

    def test_csp_script_src_allows_required_sources(self):
        """Test CSP script-src allows required sources."""
        script_src = config.SECURITY_CONFIG["content_security_policy"]["script_src"]
        assert "'self'" in script_src
        assert "'unsafe-inline'" not in script_src

    def test_csp_allows_websocket_connections(self):
        """Test CSP allows WebSocket connections."""
        connect_src = config.SECURITY_CONFIG["content_security_policy"]["connect_src"]
        assert "ws:" in connect_src or "wss:" in connect_src

    def test_csp_blocks_dangerous_sources(self):
        """Test CSP blocks dangerous sources."""
        csp = config.SECURITY_CONFIG["content_security_policy"]
        assert csp["object_src"] == ["'none'"]
        assert csp["frame_ancestors"] == ["'none'"]
        assert csp["script_src_attr"] == ["'none'"]
        assert csp["style_nonce"] is True

    def test_csp_upgrade_insecure_requests(self):
        """Test CSP has upgrade-insecure-requests."""
        assert (
            config.SECURITY_CONFIG["content_security_policy"][
                "upgrade_insecure_requests"
            ]
            is True
        )

    def test_csp_block_mixed_content(self):
        """Test CSP blocks mixed content."""
        assert (
            config.SECURITY_CONFIG["content_security_policy"]["block_mixed_content"]
            is True
        )

    def test_hsts_configuration(self):
        """Test HSTS configuration."""
        hsts = config.SECURITY_CONFIG["hsts"]
        assert hsts["enabled"] is True
        assert hsts["max_age"] > 0
        assert isinstance(hsts["include_subdomains"], bool)

    def test_hsts_max_age_is_sufficient(self):
        """Test HSTS max_age is at least 1 year."""
        max_age = config.SECURITY_CONFIG["hsts"]["max_age"]
        one_year = 31536000
        assert max_age >= one_year

    def test_x_content_type_options_enabled(self):
        """Test X-Content-Type-Options is enabled."""
        assert config.SECURITY_CONFIG["x_content_type_options"] is True

    def test_x_frame_options_configured(self):
        """Test X-Frame-Options is configured."""
        assert config.SECURITY_CONFIG["x_frame_options"] in ["DENY", "SAMEORIGIN"]

    def test_x_xss_protection_enabled(self):
        """Test X-XSS-Protection is enabled."""
        assert config.SECURITY_CONFIG["x_xss_protection"] is True

    def test_referrer_policy_configured(self):
        """Test Referrer-Policy is configured."""
        assert "referrer_policy" in config.SECURITY_CONFIG
        assert isinstance(config.SECURITY_CONFIG["referrer_policy"], str)

    def test_cross_origin_policies_configured(self):
        """Test cross-origin policies are configured."""
        assert "cross_origin_opener_policy" in config.SECURITY_CONFIG
        assert "cross_origin_resource_policy" in config.SECURITY_CONFIG

    def test_no_cache_sensitive_enabled(self):
        """Test no-cache for sensitive pages is enabled."""
        assert config.SECURITY_CONFIG["no_cache_sensitive"] is True

    def test_permissions_policy_exists(self):
        """Test permissions policy configuration exists."""
        assert "permissions_policy" in config.SECURITY_CONFIG
        pp = config.SECURITY_CONFIG["permissions_policy"]
        assert isinstance(pp, dict)
        assert "enabled" in pp
        assert "policies" in pp


class TestCookieConfiguration:
    """Test cookie configuration."""

    def test_cookie_config_exists(self):
        """Test COOKIE_CONFIG is defined."""
        assert hasattr(config, "COOKIE_CONFIG")
        assert isinstance(config.COOKIE_CONFIG, dict)

    def test_cookie_secure_flag(self):
        """Test cookie secure flag is configured."""
        assert "secure" in config.COOKIE_CONFIG
        assert isinstance(config.COOKIE_CONFIG["secure"], bool)

    def test_cookie_httponly_flag(self):
        """Test cookie httponly flag is configured."""
        assert "httponly" in config.COOKIE_CONFIG
        assert config.COOKIE_CONFIG["httponly"] is True

    def test_cookie_samesite_configured(self):
        """Test cookie samesite is configured."""
        assert "samesite" in config.COOKIE_CONFIG
        assert config.COOKIE_CONFIG["samesite"] in ["Lax", "Strict", "None"]

    def test_session_lifetime_configured(self):
        """Test session lifetime is configured."""
        assert "session_lifetime" in config.COOKIE_CONFIG
        lifetime = config.COOKIE_CONFIG["session_lifetime"]
        assert isinstance(lifetime, int)
        assert lifetime > 0

    def test_session_lifetime_reasonable(self):
        """Test session lifetime is reasonable (not too short or long)."""
        lifetime = config.COOKIE_CONFIG["session_lifetime"]
        one_hour = 3600
        thirty_days = 2592000
        assert one_hour <= lifetime <= thirty_days


class TestConfigurationIntegrity:
    """Test configuration integrity and consistency."""

    def test_all_required_configs_exist(self):
        """Test all required configuration values exist."""
        required = [
            "CLIENT_VERSION",
            "SECRET_KEY",
            "HOST",
            "PORT",
            "DEBUG",
            "DEFAULT_SERVER_ADDRESS",
            "SECURITY_CONFIG",
            "COOKIE_CONFIG",
        ]
        for attr in required:
            assert hasattr(config, attr), f"Missing required config: {attr}"

    def test_security_config_structure_complete(self):
        """Test security config has all expected keys."""
        expected_keys = [
            "content_security_policy",
            "hsts",
            "x_content_type_options",
            "x_frame_options",
            "x_xss_protection",
            "referrer_policy",
            "cross_origin_opener_policy",
            "cross_origin_resource_policy",
            "no_cache_sensitive",
            "permissions_policy",
        ]
        for key in expected_keys:
            assert key in config.SECURITY_CONFIG, f"Missing security config key: {key}"

    def test_csp_config_structure_complete(self):
        """Test CSP config has all expected directives."""
        csp = config.SECURITY_CONFIG["content_security_policy"]
        expected_directives = [
            "enabled",
            "default_src",
            "script_src",
            "script_src_attr",
            "style_src",
            "style_src_attr",
            "font_src",
            "img_src",
            "connect_src",
            "media_src",
            "object_src",
            "frame_src",
            "frame_ancestors",
            "base_uri",
            "form_action",
            "upgrade_insecure_requests",
            "block_mixed_content",
            "style_nonce",
            "strict_dynamic",
        ]
        for directive in expected_directives:
            assert directive in csp, f"Missing CSP directive: {directive}"
