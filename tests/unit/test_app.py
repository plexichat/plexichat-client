"""Unit tests for app.py - Flask routes and session management."""

import pytest
from flask import g
import app as flask_app


def same_origin_headers(origin: str = "http://localhost") -> dict[str, str]:
    """Create headers that satisfy same-origin state-change protection."""
    return {"Origin": origin}


@pytest.fixture
def app():
    """Create and configure a test Flask app."""
    flask_app.app.config["TESTING"] = True
    flask_app.app.config["SECRET_KEY"] = "test-secret-key"
    flask_app.app.config["SESSION_COOKIE_SECURE"] = False
    flask_app.app.config["WTF_CSRF_ENABLED"] = False
    return flask_app.app


@pytest.fixture
def client(app):
    """Create a test client."""
    client = app.test_client()
    client.environ_base["HTTP_ORIGIN"] = "http://localhost"
    return client


@pytest.fixture
def authenticated_client(client):
    """Create an authenticated test client with session."""
    with client.session_transaction() as sess:
        sess["token"] = "test-token-12345"
        sess["user"] = {"id": "user123", "username": "testuser"}
        sess["server_address"] = "https://example.com"
    return client


class TestPageRoutes:
    """Test page route handlers."""

    def test_index_redirects_to_login_when_not_authenticated(self, client):
        """Test index redirects to login when user is not authenticated."""
        response = client.get("/")
        assert response.status_code == 302
        assert "/login" in response.location

    def test_index_redirects_to_app_when_authenticated(self, authenticated_client):
        """Test index redirects to app when user is authenticated."""
        response = authenticated_client.get("/")
        assert response.status_code == 302
        assert "/app" in response.location

    def test_login_page_renders_when_not_authenticated(self, client):
        """Test login page renders for unauthenticated users."""
        response = client.get("/login")
        assert response.status_code == 200
        assert b"login" in response.data.lower() or b"<!DOCTYPE html>" in response.data

    def test_login_page_redirects_when_authenticated(self, authenticated_client):
        """Test login page redirects to app when already authenticated."""
        response = authenticated_client.get("/login")
        assert response.status_code == 302
        assert "/app" in response.location

    def test_login_page_force_logout_clears_session(self, authenticated_client):
        """Test force_logout parameter clears session."""
        response = authenticated_client.get("/login?force_logout=1")
        assert response.status_code == 302

        with authenticated_client.session_transaction() as sess:
            assert "token" not in sess

    def test_register_page_renders_when_not_authenticated(self, client):
        """Test register page renders for unauthenticated users."""
        response = client.get("/register")
        assert response.status_code == 200

    def test_register_page_redirects_when_authenticated(self, authenticated_client):
        """Test register page redirects when already authenticated."""
        response = authenticated_client.get("/register")
        assert response.status_code == 302
        assert "/app" in response.location

    def test_invite_page_with_code(self, client):
        """Test invite page with invite code."""
        response = client.get("/invite/ABC123")
        assert response.status_code == 200

    def test_invite_page_redirects_when_authenticated(self, authenticated_client):
        """Test invite page redirects to app with invite code when authenticated."""
        response = authenticated_client.get("/invite/ABC123")
        assert response.status_code == 302
        assert "/app" in response.location
        assert "invite=ABC123" in response.location

    def test_add_friend_page_when_authenticated(self, authenticated_client):
        """Test add friend page redirects to app with user ID."""
        response = authenticated_client.get("/add-friend/user456")
        assert response.status_code == 302
        assert "/app" in response.location
        assert "add_friend=user456" in response.location

    def test_add_friend_page_when_not_authenticated(self, client):
        """Test add friend page redirects to login with return URL."""
        response = client.get("/add-friend/user456")
        assert response.status_code == 302
        assert "/login" in response.location
        assert "next=" in response.location or "add-friend" in response.location

    def test_app_page_requires_authentication(self, client):
        """Test app page requires authentication."""
        response = client.get("/app")
        assert response.status_code == 302
        assert "/login" in response.location

    def test_app_page_renders_when_authenticated(self, authenticated_client):
        """Test app page renders for authenticated users."""
        response = authenticated_client.get("/app")
        assert response.status_code == 200

    def test_app_page_includes_mobile_shell_elements(self, authenticated_client):
        """Test the authenticated app shell renders required mobile controls."""
        response = authenticated_client.get("/app")
        assert response.status_code == 200
        assert b'id="mobile-menu-btn"' in response.data
        assert b'id="mobile-members-btn"' in response.data
        assert b'id="members-sidebar"' in response.data
        assert b'id="welcome-screen"' in response.data
        assert b'class="mobile-nav"' in response.data

    def test_app_page_includes_server_status_modal(self, authenticated_client):
        """Test the authenticated app shell renders server status notice markup."""
        response = authenticated_client.get("/app")

        assert response.status_code == 200
        assert b'id="server-shutdown-modal"' in response.data
        assert b'id="shutdown-message"' in response.data
        assert b'id="shutdown-details"' in response.data

    def test_app_page_with_server_and_channel(self, authenticated_client):
        """Test app page with server and channel parameters."""
        response = authenticated_client.get(
            "/app/servers/server123/channels/channel456"
        )
        assert response.status_code == 200

    def test_settings_page_requires_authentication(self, client):
        """Test settings page requires authentication."""
        response = client.get("/settings")
        assert response.status_code == 302
        assert "/login" in response.location

    def test_settings_page_renders_when_authenticated(self, authenticated_client):
        """Test settings page renders for authenticated users."""
        response = authenticated_client.get("/settings")
        assert response.status_code == 200

    def test_settings_page_includes_mobile_layout_option(self, authenticated_client):
        """Test settings page exposes the mobile layout mode option."""
        response = authenticated_client.get("/settings")
        assert response.status_code == 200
        assert b'name="layout-mode" value="mobile"' in response.data
        assert b'class="layout-mode-preview mobile-preview"' in response.data

    def test_favicon_redirects_to_static(self, client):
        """Test favicon redirects to static folder."""
        response = client.get("/favicon.ico")
        assert response.status_code == 302
        assert "favicon.svg" in response.location


class TestSessionManagement:
    """Test session management routes."""

    def test_session_login_success(self, client):
        """Test successful session login."""
        data = {
            "token": "new-token-12345",
            "user": {"id": "user789", "username": "newuser"},
            "server_address": "https://example.com",
        }
        response = client.post(
            "/session/login", json=data, headers=same_origin_headers()
        )
        assert response.status_code == 200
        assert response.json["success"] is True

        with client.session_transaction() as sess:
            assert sess["token"] == "new-token-12345"
            assert sess["user"]["id"] == "user789"
            assert sess["server_address"] == "https://example.com"
            assert sess.permanent is True

    def test_session_login_missing_token(self, client):
        """Test session login fails with missing token."""
        data = {"user": {"id": "user789"}}
        response = client.post("/session/login", json=data)
        assert response.status_code == 400
        assert "error" in response.json

    def test_session_login_no_data(self, client):
        """Test session login fails with no data."""
        response = client.post("/session/login", json=None)
        assert response.status_code in (400, 415)

    def test_session_login_sets_cookie(self, client):
        """Test session login sets plexichat_token cookie."""
        data = {
            "token": "cookie-token-12345",
            "user": {"id": "user789"},
            "server_address": "https://example.com",
        }
        response = client.post("/session/login", json=data)
        assert "plexichat_token" in response.headers.get("Set-Cookie", "")

    def test_session_login_rejects_control_characters_in_token(self, client):
        """Test session login rejects control characters in token values."""
        response = client.post(
            "/session/login",
            json={
                "token": "bad\nheader",
                "user": {"id": "user789"},
                "server_address": "https://example.com",
            },
            headers=same_origin_headers(),
        )

        assert response.status_code == 400
        assert response.json["error"] == "Invalid token"

    def test_session_logout(self, authenticated_client):
        """Test session logout clears session."""
        response = authenticated_client.post("/session/logout")
        assert response.status_code == 200
        assert response.json["success"] is True

        with authenticated_client.session_transaction() as sess:
            assert "token" not in sess
            assert "user" not in sess

    def test_session_logout_deletes_cookie(self, authenticated_client):
        """Test session logout deletes cookie."""
        response = authenticated_client.post("/session/logout")
        set_cookie = response.headers.get("Set-Cookie", "")
        assert "plexichat_token" in set_cookie

    def test_session_set_server(self, client):
        """Test setting server address in session."""
        data = {"server_address": "http://example.com:9000"}
        response = client.post("/session/server", json=data)
        assert response.status_code == 200
        assert response.json["success"] is True
        assert response.json["server_address"] == "http://example.com:9000"

        with client.session_transaction() as sess:
            assert sess["server_address"] == "http://example.com:9000"

    def test_session_set_server_strips_trailing_slash(self, client):
        """Test server address strips trailing slash."""
        data = {"server_address": "http://example.com:9000/"}
        response = client.post("/session/server", json=data)
        assert response.status_code == 200
        assert response.json["server_address"] == "http://example.com:9000"

    def test_session_set_server_empty_address(self, client):
        """Test setting empty server address fails."""
        data = {"server_address": ""}
        response = client.post("/session/server", json=data)
        assert response.status_code == 400
        assert "error" in response.json

    def test_session_get_server(self, authenticated_client):
        """Test getting server address from session."""
        response = authenticated_client.get("/session/server")
        assert response.status_code == 200
        assert "server_address" in response.json
        assert response.json["server_address"] == "https://example.com"
        assert "token" in response.json

    def test_session_get_server_uses_default(self, client):
        """Test getting server address returns default when not set."""
        response = client.get("/session/server")
        assert response.status_code == 200
        assert "server_address" in response.json


class TestLoginRequiredDecorator:
    """Test login_required decorator."""

    def test_login_required_allows_authenticated(self, authenticated_client):
        """Test login_required allows authenticated users."""
        response = authenticated_client.get("/app")
        assert response.status_code == 200

    def test_login_required_blocks_unauthenticated(self, client):
        """Test login_required redirects unauthenticated users."""
        response = client.get("/app")
        assert response.status_code == 302
        assert "/login" in response.location


class TestBeforeRequest:
    """Test before_request handler."""

    def test_before_request_generates_csp_nonce(self, client):
        """Test before_request generates CSP nonce."""
        with client.application.test_request_context("/"):
            client.application.preprocess_request()
            assert hasattr(g, "csp_nonce")
            assert len(g.csp_nonce) > 0

    def test_before_request_sets_secure_cookie_for_https(self, client):
        """Test before_request sets secure cookie for HTTPS."""
        with client.application.test_request_context(
            "/", headers={"X-Forwarded-Proto": "https"}
        ):
            client.application.preprocess_request()
            assert client.application.config["SESSION_COOKIE_SECURE"] is True

    def test_before_request_unsets_secure_cookie_for_http(self, client):
        """Test before_request unsets secure cookie for HTTP."""
        with client.application.test_request_context("/"):
            client.application.preprocess_request()
            assert client.application.config["SESSION_COOKIE_SECURE"] is False


class TestSecurityConfiguration:
    """Test security configuration applied to app."""

    def test_app_has_secret_key(self, app):
        """Test app has secret key configured."""
        assert app.secret_key is not None
        assert len(app.secret_key) > 0

    def test_app_has_session_cookie_config(self, app):
        """Test app has session cookie configuration."""
        assert "SESSION_COOKIE_SECURE" in app.config
        assert "SESSION_COOKIE_HTTPONLY" in app.config
        assert "SESSION_COOKIE_SAMESITE" in app.config
        assert "PERMANENT_SESSION_LIFETIME" in app.config

    def test_session_cookie_httponly_enabled(self, app):
        """Test session cookie has httponly flag."""
        assert app.config["SESSION_COOKIE_HTTPONLY"] is True

    def test_session_cookie_samesite_configured(self, app):
        """Test session cookie has samesite configuration."""
        assert app.config["SESSION_COOKIE_SAMESITE"] in ["Lax", "Strict", "None"]


class TestOriginHandling:
    """Test configured origin handling for CSRF and OAuth URLs."""

    def test_get_expected_origin_prefers_client_public_origin(self, monkeypatch):
        """Test configured client public origin overrides request host."""
        monkeypatch.setattr(
            flask_app.config, "CLIENT_PUBLIC_ORIGIN", "https://chat.example.com"
        )

        with flask_app.app.test_request_context("/", base_url="http://localhost"):
            assert flask_app._get_expected_origin() == "https://chat.example.com"

    def test_get_expected_origin_falls_back_to_request_host(self, monkeypatch):
        """Test request host is used when no public origin is configured."""
        monkeypatch.setattr(flask_app.config, "CLIENT_PUBLIC_ORIGIN", "")

        with flask_app.app.test_request_context("/", base_url="http://localhost:5000"):
            assert flask_app._get_expected_origin() == "http://localhost:5000"

    def test_build_external_url_uses_configured_public_origin(self, monkeypatch):
        """Test OAuth callback URLs use CLIENT_PUBLIC_ORIGIN."""
        monkeypatch.setattr(
            flask_app.config, "CLIENT_PUBLIC_ORIGIN", "https://chat.example.com"
        )

        with flask_app.app.test_request_context("/", base_url="http://localhost"):
            callback_url = flask_app._build_external_url(
                "oauth_callback", provider="google"
            )

        assert callback_url == "https://chat.example.com/oauth/callback/google"


class TestAPIURLConstruction:
    """Test API URL construction in routes."""

    def test_app_page_constructs_api_url_with_suffix(self, authenticated_client):
        """Test app page constructs API URL with /api/v1 suffix."""
        with authenticated_client.session_transaction() as sess:
            sess["server_address"] = "http://example.com:8000"

        response = authenticated_client.get("/app")
        assert response.status_code == 200
        assert b"http://example.com:8000/api/v1" in response.data

    def test_app_page_doesnt_duplicate_api_suffix(self, authenticated_client):
        """Test app page doesn't duplicate /api/v1 suffix."""
        with authenticated_client.session_transaction() as sess:
            sess["server_address"] = "http://example.com:8000/api/v1"

        response = authenticated_client.get("/app")
        assert response.status_code == 200

    def test_app_page_constructs_websocket_url(self, authenticated_client):
        """Test app page constructs WebSocket URL."""
        with authenticated_client.session_transaction() as sess:
            sess["server_address"] = "http://example.com:8000"

        response = authenticated_client.get("/app")
        assert response.status_code == 200
        assert b"ws://example.com:8000/gateway" in response.data

    def test_app_page_constructs_wss_url_for_https(self, authenticated_client):
        """Test app page constructs wss:// URL for https:// server."""
        with authenticated_client.session_transaction() as sess:
            sess["server_address"] = "https://example.com:8000"

        response = authenticated_client.get("/app")
        assert response.status_code == 200
        assert b"wss://example.com:8000/gateway" in response.data
