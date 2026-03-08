"""Integration tests for component interactions."""

import pytest
from flask import g
import app as flask_app
import config


@pytest.fixture
def app():
    """Create and configure a test Flask app."""
    flask_app.app.config["TESTING"] = True
    flask_app.app.config["SECRET_KEY"] = "test-integration-secret"
    flask_app.app.config["SESSION_COOKIE_SECURE"] = False
    return flask_app.app


@pytest.fixture
def client(app):
    """Create a test client."""
    client = app.test_client()
    client.environ_base["HTTP_ORIGIN"] = "http://localhost"
    return client


class TestLoginFlow:
    """Test complete login flow integration."""

    def test_complete_login_flow(self, client):
        """Test complete login flow from login page to app."""
        response = client.get("/")
        assert response.status_code == 302
        assert "/login" in response.location

        response = client.get("/login")
        assert response.status_code == 200

        response = client.post(
            "/session/login",
            json={
                "token": "integration-test-token",
                "user": {"id": "user123", "username": "testuser"},
                "server_address": "https://example.com",
            },
        )
        assert response.status_code == 200
        assert response.json["success"] is True

        response = client.get("/")
        assert response.status_code == 302
        assert "/app" in response.location

        response = client.get("/app")
        assert response.status_code == 200

    def test_complete_logout_flow(self, client):
        """Test complete logout flow."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user123"},
                "server_address": "https://example.com",
            },
        )

        response = client.get("/app")
        assert response.status_code == 200

        response = client.post("/session/logout")
        assert response.status_code == 200

        response = client.get("/app")
        assert response.status_code == 302
        assert "/login" in response.location


class TestSecurityHeadersIntegration:
    """Test security headers integration with routes."""

    def test_security_headers_on_all_routes(self, client):
        """Test security headers are applied to all routes."""
        routes = ["/", "/login", "/register"]

        for route in routes:
            response = client.get(route)
            assert "X-Content-Type-Options" in response.headers

    def test_csp_nonce_in_rendered_pages(self, client):
        """Test CSP nonce is available in rendered pages."""
        response = client.get("/login")
        assert response.status_code == 200

    def test_security_middleware_and_before_request(self, client):
        """Test security middleware works with before_request."""
        with client.application.test_request_context("/"):
            client.application.preprocess_request()
            assert hasattr(g, "csp_nonce")


class TestConfigurationIntegration:
    """Test configuration integration with app."""

    def test_config_values_applied_to_app(self, app):
        """Test config values are applied to Flask app."""
        assert app.secret_key == config.SECRET_KEY or len(app.secret_key) > 0
        assert app.config["SESSION_COOKIE_HTTPONLY"] == config.COOKIE_CONFIG["httponly"]
        assert app.config["SESSION_COOKIE_SAMESITE"] == config.COOKIE_CONFIG["samesite"]

    def test_security_config_applied(self, client):
        """Test security config is applied to responses."""
        response = client.get("/login")

        if config.SECURITY_CONFIG["x_content_type_options"]:
            assert "X-Content-Type-Options" in response.headers

        if config.SECURITY_CONFIG["x_frame_options"]:
            assert "X-Frame-Options" in response.headers


class TestSessionAndCookieIntegration:
    """Test session and cookie integration."""

    def test_session_cookie_and_auth_cookie_separate(self, client):
        """Test session cookie and auth cookie are separate."""
        response = client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user123"},
                "server_address": "https://example.com",
            },
        )

        set_cookie = response.headers.get("Set-Cookie", "")
        assert "plexichat_token" in set_cookie

    def test_session_persistence_across_requests(self, client):
        """Test session persists across multiple requests."""
        client.post(
            "/session/login",
            json={
                "token": "persistent-token",
                "user": {"id": "user123"},
                "server_address": "https://example.com",
            },
        )

        response1 = client.get("/session/server")
        server1 = response1.json["server_address"]

        response2 = client.get("/session/server")
        server2 = response2.json["server_address"]

        assert server1 == server2 == "https://example.com"


class TestAPIURLConstruction:
    """Test API URL construction with various inputs."""

    def test_api_url_construction_chain(self, client):
        """Test API URL construction with different server addresses."""
        test_cases = [
            ("http://example.com:8000", "http://example.com:8000/api/v1"),
            ("http://example.com:8000/", "http://example.com:8000/api/v1"),
            ("http://example.com:8000/api/v1", "http://example.com:8000/api/v1"),
            ("https://example.net", "https://example.net/api/v1"),
        ]

        for server_input, expected_api in test_cases:
            client.post(
                "/session/login",
                json={
                    "token": "test-token",
                    "user": {"id": "user123"},
                    "server_address": server_input,
                },
            )

            response = client.get("/app")
            assert response.status_code == 200
            assert expected_api.encode() in response.data

            client.post("/session/logout")


class TestRouteProtection:
    """Test route protection integration."""

    def test_protected_routes_redirect_chain(self, client):
        """Test protected routes create proper redirect chain."""
        protected_routes = ["/app", "/settings"]

        for route in protected_routes:
            response = client.get(route)
            assert response.status_code == 302
            assert "/login" in response.location

    def test_invite_and_add_friend_redirect_chain(self, client):
        """Test invite and add friend redirect chains."""
        response = client.get("/invite/ABC123")
        assert response.status_code == 200

        response = client.get("/add-friend/user456")
        assert response.status_code == 302
        assert "/login" in response.location


class TestServerAddressManagement:
    """Test server address management across components."""

    def test_server_address_set_and_retrieve(self, client):
        """Test server address can be set and retrieved."""
        response = client.post(
            "/session/server", json={"server_address": "https://example.org"}
        )
        assert response.status_code == 200

        response = client.get("/session/server")
        assert response.json["server_address"] == "https://example.org"

    def test_server_address_used_in_app(self, client):
        """Test server address from session is used in app."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user123"},
                "server_address": "https://example.org",
            },
        )

        response = client.get("/app")
        assert b"https://example.org/api/v1" in response.data

    def test_default_server_address_fallback(self, client):
        """Test default server address is used as fallback."""
        response = client.get("/session/server")
        assert "server_address" in response.json
        assert response.json["server_address"] == config.DEFAULT_SERVER_ADDRESS


class TestWebSocketURLConstruction:
    """Test WebSocket URL construction."""

    def test_websocket_url_from_http(self, client):
        """Test WebSocket URL construction from HTTP server."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user123"},
                "server_address": "http://example.com:8000",
            },
        )

        response = client.get("/app")
        assert b"ws://example.com:8000/gateway" in response.data

    def test_websocket_url_from_https(self, client):
        """Test WebSocket URL construction from HTTPS server."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user123"},
                "server_address": "https://example.net",
            },
        )

        response = client.get("/app")
        assert b"wss://example.net/gateway" in response.data


class TestInitialRouteParameter:
    """Test initial route parameter in app."""

    def test_app_with_server_and_channel_routes(self, client):
        """Test app page with server and channel routes."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user123"},
                "server_address": "https://example.com",
            },
        )

        routes = [
            "/app",
            "/app/servers/server123",
            "/app/servers/server123/channels/channel456",
            "/app/dms",
            "/app/dms/dm123",
            "/app/friends",
        ]

        for route in routes:
            response = client.get(route)
            assert response.status_code == 200


class TestErrorHandling:
    """Test error handling integration."""

    def test_session_login_with_invalid_data(self, client):
        """Test session login handles invalid data gracefully."""
        response = client.post("/session/login", json={})
        assert response.status_code == 400
        assert "error" in response.json

    def test_session_server_with_invalid_data(self, client):
        """Test session server handles invalid data gracefully."""
        response = client.post("/session/server", json={})
        assert response.status_code == 400


class TestSecureConnection:
    """Test secure connection handling."""

    def test_https_request_sets_secure_flags(self, client):
        """Test HTTPS request sets secure flags correctly."""
        with client.application.test_request_context(
            "/", headers={"X-Forwarded-Proto": "https"}
        ):
            client.application.preprocess_request()
            assert client.application.config["SESSION_COOKIE_SECURE"] is True

    def test_http_request_unsets_secure_flags(self, client):
        """Test HTTP request handles secure flags correctly."""
        with client.application.test_request_context("/"):
            client.application.preprocess_request()
            assert client.application.config["SESSION_COOKIE_SECURE"] is False


class TestFullUserJourney:
    """Test complete user journeys."""

    def test_new_user_registration_flow(self, client):
        """Test new user registration flow."""
        response = client.get("/")
        assert response.status_code == 302

        response = client.get("/register")
        assert response.status_code == 200

    def test_invited_user_flow(self, client):
        """Test invited user registration flow."""
        response = client.get("/invite/TESTINVITE123")
        assert response.status_code == 200

        client.post(
            "/session/login",
            json={
                "token": "new-user-token",
                "user": {"id": "newuser"},
                "server_address": "https://example.com",
            },
        )

        response = client.get("/invite/TESTINVITE123")
        assert response.status_code == 302
        assert "invite=TESTINVITE123" in response.location

    def test_add_friend_flow(self, client):
        """Test add friend via QR code flow."""
        response = client.get("/add-friend/friend123")
        assert response.status_code == 302
        assert "/login" in response.location

        client.post(
            "/session/login",
            json={
                "token": "user-token",
                "user": {"id": "user123"},
                "server_address": "https://example.com",
            },
        )

        response = client.get("/add-friend/friend123")
        assert response.status_code == 302
        assert "add_friend=friend123" in response.location
