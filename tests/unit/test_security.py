"""Unit tests for utils/security.py - Security utilities."""

import pytest
import base64
from unittest.mock import Mock
from flask import Flask, g
from utils.security import (
    generate_csp_nonce,
    get_csp_nonce,
    build_csp_header,
    build_permissions_policy,
    apply_security_headers,
    create_security_middleware,
    get_default_security_config,
)


@pytest.fixture
def app():
    """Create a test Flask app."""
    app = Flask(__name__)
    app.config["TESTING"] = True
    return app


@pytest.fixture
def mock_response():
    """Create a mock Flask response."""
    response = Mock()
    response.headers = {}
    response.content_type = "text/html"
    return response


class TestCSPNonceGeneration:
    """Test CSP nonce generation."""

    def test_generate_csp_nonce_returns_string(self):
        """Test generate_csp_nonce returns a string."""
        nonce = generate_csp_nonce()
        assert isinstance(nonce, str)

    def test_generate_csp_nonce_is_base64(self):
        """Test nonce is valid base64."""
        nonce = generate_csp_nonce()
        try:
            decoded = base64.b64decode(nonce)
            assert len(decoded) == 16
        except Exception:
            pytest.fail("Nonce is not valid base64")

    def test_generate_csp_nonce_is_unique(self):
        """Test each nonce is unique."""
        nonces = [generate_csp_nonce() for _ in range(100)]
        assert len(nonces) == len(set(nonces))

    def test_generate_csp_nonce_length(self):
        """Test nonce has expected length."""
        nonce = generate_csp_nonce()
        assert len(nonce) > 0
        decoded = base64.b64decode(nonce)
        assert len(decoded) == 16

    def test_get_csp_nonce_creates_nonce(self, app):
        """Test get_csp_nonce creates nonce if not exists."""
        with app.test_request_context():
            nonce = get_csp_nonce()
            assert isinstance(nonce, str)
            assert len(nonce) > 0

    def test_get_csp_nonce_reuses_existing(self, app):
        """Test get_csp_nonce reuses existing nonce in request."""
        with app.test_request_context():
            nonce1 = get_csp_nonce()
            nonce2 = get_csp_nonce()
            assert nonce1 == nonce2

    def test_get_csp_nonce_stores_in_g(self, app):
        """Test nonce is stored in Flask g object."""
        with app.test_request_context():
            nonce = get_csp_nonce()
            assert hasattr(g, "csp_nonce")
            assert g.csp_nonce == nonce


class TestCSPHeaderBuilding:
    """Test CSP header construction."""

    def test_build_csp_header_basic(self):
        """Test basic CSP header construction."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "style_src": ["'self'"],
                "img_src": ["'self'", "data:"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": True,
                "block_mixed_content": True,
                "strict_dynamic": False,
            }
        }
        nonce = "test-nonce-123"
        csp = build_csp_header(config, nonce)

        assert "default-src" in csp
        assert "'self'" in csp
        assert f"'nonce-{nonce}'" in csp

    def test_build_csp_header_disabled(self):
        """Test CSP header is empty when disabled."""
        config = {"content_security_policy": {"enabled": False}}
        csp = build_csp_header(config, "nonce")
        assert csp == ""

    def test_build_csp_header_includes_nonce(self):
        """Test CSP header includes nonce in script-src."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "script_src": ["'self'"],
                "default_src": ["'self'"],
                "style_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
                "block_mixed_content": False,
            }
        }
        nonce = "abc123xyz"
        csp = build_csp_header(config, nonce)
        assert f"'nonce-{nonce}'" in csp
        assert "script-src" in csp

    def test_build_csp_header_blocks_inline_handlers(self):
        """Test CSP can explicitly block inline event handlers."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "script_src_attr": ["'none'"],
                "style_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
                "block_mixed_content": False,
            }
        }

        csp = build_csp_header(config, "nonce")
        assert "script-src-attr 'none'" in csp

    def test_build_csp_header_strict_dynamic(self):
        """Test CSP header includes strict-dynamic when enabled."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "script_src": ["'self'"],
                "strict_dynamic": True,
                "default_src": ["'self'"],
                "style_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
                "block_mixed_content": False,
            }
        }
        csp = build_csp_header(config, "nonce")
        assert "'strict-dynamic'" in csp

    def test_build_csp_header_style_nonce(self):
        """Test CSP header includes nonce in style-src when enabled."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "style_src": ["'self'"],
                "style_nonce": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
                "block_mixed_content": False,
            }
        }
        nonce = "style-nonce-456"
        csp = build_csp_header(config, nonce)
        assert "style-src" in csp
        assert f"'nonce-{nonce}'" in csp

    def test_build_csp_header_includes_style_src_attr(self):
        """Test CSP header includes style-src-attr when configured."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "style_src": ["'self'"],
                "style_src_attr": ["'unsafe-inline'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
                "block_mixed_content": False,
            }
        }

        csp = build_csp_header(config, "nonce")
        assert "style-src-attr 'unsafe-inline'" in csp

    def test_build_csp_header_upgrade_insecure_requests(self):
        """Test CSP header includes upgrade-insecure-requests."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "upgrade_insecure_requests": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "style_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "block_mixed_content": False,
            }
        }
        csp = build_csp_header(config, "nonce")
        assert "upgrade-insecure-requests" in csp

    def test_build_csp_header_block_mixed_content(self):
        """Test CSP header includes block-all-mixed-content."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "block_mixed_content": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "style_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
            }
        }
        csp = build_csp_header(config, "nonce")
        assert "block-all-mixed-content" in csp

    def test_build_csp_header_all_directives(self):
        """Test CSP header includes all standard directives."""
        config = {
            "content_security_policy": {
                "enabled": True,
                "default_src": ["'self'"],
                "script_src": ["'self'"],
                "style_src": ["'self'"],
                "img_src": ["'self'"],
                "font_src": ["'self'"],
                "connect_src": ["'self'"],
                "media_src": ["'self'"],
                "object_src": ["'none'"],
                "frame_src": ["'none'"],
                "frame_ancestors": ["'none'"],
                "base_uri": ["'self'"],
                "form_action": ["'self'"],
                "upgrade_insecure_requests": False,
                "block_mixed_content": False,
            }
        }
        csp = build_csp_header(config, "nonce")

        directives = [
            "default-src",
            "script-src",
            "style-src",
            "img-src",
            "font-src",
            "connect-src",
            "media-src",
            "object-src",
            "frame-src",
            "frame-ancestors",
            "base-uri",
            "form-action",
        ]
        for directive in directives:
            assert directive in csp


class TestPermissionsPolicy:
    """Test Permissions-Policy header construction."""

    def test_build_permissions_policy_disabled(self):
        """Test Permissions-Policy is empty when disabled."""
        config = {"permissions_policy": {"enabled": False}}
        pp = build_permissions_policy(config)
        assert pp == ""

    def test_build_permissions_policy_default(self):
        """Test Permissions-Policy with default policies."""
        config = {"permissions_policy": {"enabled": True, "policies": {}}}
        pp = build_permissions_policy(config)
        assert len(pp) > 0
        assert "camera=" in pp
        assert "microphone=" in pp
        assert "geolocation=" in pp

    def test_build_permissions_policy_custom_overrides(self):
        """Test Permissions-Policy with custom overrides."""
        config = {
            "permissions_policy": {
                "enabled": True,
                "policies": {
                    "camera": '(self "https://trusted.com")',
                    "microphone": "()",
                },
            }
        }
        pp = build_permissions_policy(config)
        assert 'camera=(self "https://trusted.com")' in pp
        assert "microphone=()" in pp

    def test_build_permissions_policy_restrictive_defaults(self):
        """Test Permissions-Policy defaults are restrictive."""
        config = {"permissions_policy": {"enabled": True, "policies": {}}}
        pp = build_permissions_policy(config)
        assert "geolocation=()" in pp
        assert "payment=()" in pp


class TestSecurityHeaders:
    """Test security headers application."""

    def test_apply_security_headers_csp(self, mock_response):
        """Test CSP header is applied."""
        config = {
            "security": {
                "content_security_policy": {
                    "enabled": True,
                    "default_src": ["'self'"],
                    "script_src": ["'self'"],
                    "style_src": ["'self'"],
                    "img_src": ["'self'"],
                    "font_src": ["'self'"],
                    "connect_src": ["'self'"],
                    "media_src": ["'self'"],
                    "object_src": ["'none'"],
                    "frame_src": ["'none'"],
                    "frame_ancestors": ["'none'"],
                    "base_uri": ["'self'"],
                    "form_action": ["'self'"],
                    "upgrade_insecure_requests": False,
                    "block_mixed_content": False,
                }
            }
        }
        response = apply_security_headers(mock_response, config, "test-nonce")
        assert "Content-Security-Policy" in response.headers

    def test_apply_security_headers_csp_report_only(self, mock_response):
        """Test CSP report-only mode."""
        config = {
            "security": {
                "content_security_policy": {
                    "enabled": True,
                    "default_src": ["'self'"],
                    "script_src": ["'self'"],
                    "style_src": ["'self'"],
                    "img_src": ["'self'"],
                    "font_src": ["'self'"],
                    "connect_src": ["'self'"],
                    "media_src": ["'self'"],
                    "object_src": ["'none'"],
                    "frame_src": ["'none'"],
                    "frame_ancestors": ["'none'"],
                    "base_uri": ["'self'"],
                    "form_action": ["'self'"],
                    "upgrade_insecure_requests": False,
                    "block_mixed_content": False,
                },
                "csp_report_only": True,
            }
        }
        response = apply_security_headers(mock_response, config, "nonce")
        assert "Content-Security-Policy-Report-Only" in response.headers
        assert "Content-Security-Policy" not in response.headers

    def test_apply_security_headers_hsts(self, mock_response):
        """Test HSTS header is applied."""
        config = {
            "security": {
                "hsts": {
                    "enabled": True,
                    "max_age": 31536000,
                    "include_subdomains": True,
                    "preload": False,
                }
            }
        }
        response = apply_security_headers(mock_response, config, "nonce")
        assert "Strict-Transport-Security" in response.headers
        assert "max-age=31536000" in response.headers["Strict-Transport-Security"]
        assert "includeSubDomains" in response.headers["Strict-Transport-Security"]

    def test_apply_security_headers_hsts_with_preload(self, mock_response):
        """Test HSTS header with preload."""
        config = {
            "security": {
                "hsts": {
                    "enabled": True,
                    "max_age": 31536000,
                    "include_subdomains": True,
                    "preload": True,
                }
            }
        }
        response = apply_security_headers(mock_response, config, "nonce")
        assert "preload" in response.headers["Strict-Transport-Security"]

    def test_apply_security_headers_x_content_type_options(self, mock_response):
        """Test X-Content-Type-Options header."""
        config = {"security": {"x_content_type_options": True}}
        response = apply_security_headers(mock_response, config, "nonce")
        assert response.headers["X-Content-Type-Options"] == "nosniff"

    def test_apply_security_headers_x_frame_options(self, mock_response):
        """Test X-Frame-Options header."""
        config = {"security": {"x_frame_options": "DENY"}}
        response = apply_security_headers(mock_response, config, "nonce")
        assert response.headers["X-Frame-Options"] == "DENY"

    def test_apply_security_headers_x_xss_protection(self, mock_response):
        """Test X-XSS-Protection header."""
        config = {"security": {"x_xss_protection": True}}
        response = apply_security_headers(mock_response, config, "nonce")
        assert response.headers["X-XSS-Protection"] == "1; mode=block"

    def test_apply_security_headers_referrer_policy(self, mock_response):
        """Test Referrer-Policy header."""
        config = {"security": {"referrer_policy": "strict-origin-when-cross-origin"}}
        response = apply_security_headers(mock_response, config, "nonce")
        assert response.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"

    def test_apply_security_headers_cross_origin_policies(self, mock_response):
        """Test cross-origin policy headers."""
        config = {
            "security": {
                "cross_origin_opener_policy": "same-origin",
                "cross_origin_embedder_policy": "require-corp",
                "cross_origin_resource_policy": "same-origin",
            }
        }
        response = apply_security_headers(mock_response, config, "nonce")
        assert response.headers["Cross-Origin-Opener-Policy"] == "same-origin"
        assert response.headers["Cross-Origin-Embedder-Policy"] == "require-corp"
        assert response.headers["Cross-Origin-Resource-Policy"] == "same-origin"

    def test_apply_security_headers_cache_control_for_html(self, mock_response):
        """Test no-cache headers for HTML responses."""
        mock_response.content_type = "text/html"
        config = {"security": {"no_cache_sensitive": True}}
        response = apply_security_headers(mock_response, config, "nonce")
        assert "Cache-Control" in response.headers
        assert "no-store" in response.headers["Cache-Control"]
        assert "Pragma" in response.headers
        assert "Expires" in response.headers

    def test_apply_security_headers_no_cache_disabled(self, mock_response):
        """Test cache headers not applied when disabled."""
        config = {"security": {"no_cache_sensitive": False}}
        response = apply_security_headers(mock_response, config, "nonce")
        assert (
            "Cache-Control" not in response.headers
            or "no-store" not in response.headers.get("Cache-Control", "")
        )


class TestSecurityMiddleware:
    """Test security middleware creation."""

    def test_create_security_middleware(self, app):
        """Test middleware is created and registered."""
        config = {"security": {"content_security_policy": {"enabled": False}}}
        create_security_middleware(app, config)

        assert len(app.after_request_funcs) > 0
        assert len(app.template_context_processors) > 0

    def test_middleware_adds_headers_to_response(self, app):
        """Test middleware adds security headers to responses."""
        config = {
            "security": {
                "x_content_type_options": True,
                "content_security_policy": {"enabled": False},
            }
        }
        create_security_middleware(app, config)

        @app.route("/test")
        def test_route():
            return "test"

        with app.test_client() as client:
            response = client.get("/test")
            assert "X-Content-Type-Options" in response.headers

    def test_middleware_injects_csp_nonce_in_templates(self, app):
        """Test middleware makes CSP nonce available in templates."""
        config = {"security": {}}
        create_security_middleware(app, config)

        with app.test_request_context():
            processors = app.template_context_processors[None]
            context = {}
            for processor in processors:
                context.update(processor())

            assert "csp_nonce" in context
            assert isinstance(context["csp_nonce"], str)


class TestDefaultConfiguration:
    """Test default security configuration."""

    def test_get_default_security_config_structure(self):
        """Test default config has expected structure."""
        config = get_default_security_config()
        assert "security" in config
        assert "cookies" in config

    def test_get_default_security_config_csp(self):
        """Test default config has CSP settings."""
        config = get_default_security_config()
        assert "content_security_policy" in config["security"]
        assert config["security"]["content_security_policy"]["enabled"] is True

    def test_get_default_security_config_hsts(self):
        """Test default config has HSTS settings."""
        config = get_default_security_config()
        assert "hsts" in config["security"]
        assert config["security"]["hsts"]["enabled"] is True

    def test_get_default_security_config_cookies(self):
        """Test default config has secure cookie settings."""
        config = get_default_security_config()
        assert config["cookies"]["httponly"] is True
        assert config["cookies"]["samesite"] in ["Lax", "Strict"]

    def test_get_default_security_config_is_restrictive(self):
        """Test default config is restrictive/secure."""
        config = get_default_security_config()
        csp = config["security"]["content_security_policy"]

        assert csp["object_src"] == ["'none'"]
        assert csp["frame_src"] == ["'none'"]
        assert csp["frame_ancestors"] == ["'none'"]
        assert csp["base_uri"] == ["'self'"]
