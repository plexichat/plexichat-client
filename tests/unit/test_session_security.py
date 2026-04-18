"""Unit tests for session management security in app.py."""

import pytest
import app as flask_app


def same_origin_headers(origin: str = "http://localhost") -> dict[str, str]:
    """Create headers that satisfy same-origin state-change protection."""
    return {"Origin": origin}


@pytest.fixture
def app():
    """Create and configure a test Flask app."""
    flask_app.app.config["TESTING"] = True
    flask_app.app.config["SECRET_KEY"] = "test-secret-key-for-security-tests"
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
    """Create an authenticated test client."""
    with client.session_transaction() as sess:
        sess["token"] = "secure-token-abc123"
        sess["user"] = {"id": "user123", "username": "secureuser"}
        sess["server_address"] = "https://example.com"
    return client


class TestSessionSecurityConfiguration:
    """Test session security configuration."""

    def test_session_has_secret_key(self, app):
        """Test session has a strong secret key."""
        assert app.secret_key is not None
        assert len(app.secret_key) > 16

    def test_session_cookie_httponly(self, app):
        """Test session cookie has httponly flag."""
        assert app.config["SESSION_COOKIE_HTTPONLY"] is True

    def test_session_cookie_samesite(self, app):
        """Test session cookie has samesite attribute."""
        assert app.config["SESSION_COOKIE_SAMESITE"] in ["Lax", "Strict", "None"]

    def test_session_cookie_secure_dynamic(self, client):
        """Test session cookie secure flag is set dynamically."""
        with client.application.test_request_context(
            "/", headers={"X-Forwarded-Proto": "https"}
        ):
            client.application.preprocess_request()
            assert client.application.config["SESSION_COOKIE_SECURE"] is True

        with client.application.test_request_context("/"):
            client.application.preprocess_request()
            assert client.application.config["SESSION_COOKIE_SECURE"] is False

    def test_permanent_session_lifetime_configured(self, app):
        """Test permanent session lifetime is configured."""
        assert "PERMANENT_SESSION_LIFETIME" in app.config
        assert app.config["PERMANENT_SESSION_LIFETIME"] > 0


class TestSessionTokenSecurity:
    """Test session token security."""

    def test_session_login_requires_token(self, client):
        """Test session login requires token."""
        response = client.post("/session/login", json={"user": {"id": "user1"}})
        assert response.status_code == 400
        assert "error" in response.json

    def test_session_login_rejects_empty_token(self, client):
        """Test session login rejects empty token."""
        response = client.post(
            "/session/login", json={"token": "", "user": {"id": "user1"}}
        )
        assert response.status_code == 400

    def test_session_login_rejects_null_token(self, client):
        """Test session login rejects null token."""
        response = client.post(
            "/session/login", json={"token": None, "user": {"id": "user1"}}
        )
        assert response.status_code == 400

    def test_session_stores_token_securely(self, client):
        """Test session stores token in server-side session."""
        token = "secure-token-xyz789"
        response = client.post(
            "/session/login",
            json={
                "token": token,
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
            headers=same_origin_headers(),
        )
        assert response.status_code == 200

        with client.session_transaction() as sess:
            assert sess["token"] == token
            assert sess.permanent is True

    def test_session_token_not_exposed_in_response(self, client):
        """Test session token is not exposed in response body."""
        token = "secret-token-should-not-leak"
        response = client.post(
            "/session/login",
            json={
                "token": token,
                "user": {"id": "user1"},
                "server_address": "https://example.org",
            },
        )
        assert token not in response.get_data(as_text=True)

    def test_session_login_clears_existing_session_data(self, client):
        """Test login clears pre-existing session state to limit fixation risk."""
        with client.session_transaction() as sess:
            sess["old_data"] = "stale"

        response = client.post(
            "/session/login",
            json={
                "token": "secure-token-xyz789",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
            headers=same_origin_headers(),
        )

        assert response.status_code == 200
        with client.session_transaction() as sess:
            assert "old_data" not in sess

    def test_session_login_rejects_non_object_user_payload(self, client):
        """Test session login rejects malformed user payloads."""
        response = client.post(
            "/session/login",
            json={
                "token": "secure-token-xyz789",
                "user": ["not", "an", "object"],
                "server_address": "https://example.org",
            },
            headers=same_origin_headers(),
        )

        assert response.status_code == 400
        assert response.json["error"] == "Invalid user payload"

    def test_session_login_accepts_same_origin_fetch_metadata_without_origin(
        self, client
    ):
        """Allow same-origin browser fetch metadata when Origin/Referer are omitted."""
        response = client.post(
            "/session/login",
            json={
                "token": "secure-token-xyz789",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
            headers={"Sec-Fetch-Site": "same-origin"},
            environ_overrides={"HTTP_ORIGIN": "", "HTTP_REFERER": ""},
        )

        assert response.status_code == 200
        assert response.json["success"] is True

    def test_session_login_rejects_cross_site_fetch_metadata_without_origin(
        self, client
    ):
        """Reject cross-site fetch metadata when Origin/Referer are omitted."""
        response = client.post(
            "/session/login",
            json={
                "token": "secure-token-xyz789",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
            headers={"Sec-Fetch-Site": "cross-site"},
            environ_overrides={"HTTP_ORIGIN": "", "HTTP_REFERER": ""},
        )

        assert response.status_code == 403
        assert response.json["error"] == "CSRF validation failed"

    def test_session_login_accepts_request_origin_when_public_origin_differs(
        self, client
    ):
        """Allow the active request origin alongside a configured public origin."""
        original_public_origin = flask_app.config.CLIENT_PUBLIC_ORIGIN
        flask_app.config.CLIENT_PUBLIC_ORIGIN = "http://localhost:5000"
        try:
            response = client.post(
                "/session/login",
                base_url="http://127.0.0.1:5000",
                headers=same_origin_headers("http://127.0.0.1:5000"),
                json={
                    "token": "secure-token-xyz789",
                    "user": {"id": "user1"},
                    "server_address": "https://example.com",
                },
            )
        finally:
            flask_app.config.CLIENT_PUBLIC_ORIGIN = original_public_origin

        assert response.status_code == 200
        assert response.json["success"] is True

    def test_session_logout_clears_token(self, authenticated_client):
        """Test logout completely clears token from session."""
        response = authenticated_client.post("/session/logout")
        assert response.status_code == 200

        with authenticated_client.session_transaction() as sess:
            assert "token" not in sess
            assert "user" not in sess
            assert "server_address" not in sess

    def test_session_get_server_exposes_token_only_to_authenticated(self, client):
        """Test /session/server endpoint exposes token."""
        response = client.get("/session/server")
        assert response.status_code == 200
        assert response.json.get("token") is None or response.json.get("token") == ""


class TestCookieSecurity:
    """Test cookie security."""

    def test_login_sets_httponly_cookie(self, client):
        """Test login sets httponly cookie."""
        response = client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        set_cookie = response.headers.get("Set-Cookie", "")
        assert "HttpOnly" in set_cookie

    def test_login_sets_secure_cookie_for_https(self, client):
        """Test login sets secure cookie for HTTPS requests."""
        response = client.post(
            "/session/login",
            base_url="https://localhost",
            headers=same_origin_headers("https://localhost"),
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        set_cookie = response.headers.get("Set-Cookie", "")
        assert "Secure" in set_cookie or "secure" in set_cookie.lower()

    def test_login_sets_samesite_cookie(self, client):
        """Test login sets SameSite cookie attribute."""
        response = client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        set_cookie = response.headers.get("Set-Cookie", "")
        assert "SameSite" in set_cookie

    def test_login_cookie_max_age(self, client):
        """Test login cookie has appropriate max age."""
        response = client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        set_cookie = response.headers.get("Set-Cookie", "")
        assert "Max-Age" in set_cookie or "max-age" in set_cookie.lower()

    def test_logout_deletes_cookie(self, authenticated_client):
        """Test logout deletes the authentication cookie."""
        response = authenticated_client.post("/session/logout")

        set_cookie = response.headers.get("Set-Cookie", "")
        assert "plexichat_token" in set_cookie
        assert "Max-Age=0" in set_cookie or "expires" in set_cookie.lower()

    def test_cookie_name_is_consistent(self, client):
        """Test cookie name is consistent across operations."""
        login_response = client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        logout_response = client.post("/session/logout")

        login_cookie = login_response.headers.get("Set-Cookie", "")
        logout_cookie = logout_response.headers.get("Set-Cookie", "")

        assert "plexichat_token" in login_cookie
        assert "plexichat_token" in logout_cookie


class TestSessionFixation:
    """Test protection against session fixation attacks."""

    def test_login_creates_new_session(self, client):
        """Test login creates a new session."""
        with client.session_transaction() as sess:
            sess["old_data"] = "should_be_cleared"

        client.post(
            "/session/login",
            json={
                "token": "new-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        with client.session_transaction() as sess:
            assert "token" in sess
            assert sess["token"] == "new-token"

    def test_session_modified_flag_set(self, client):
        """Test session modified flag is set on login."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        with client.session_transaction() as sess:
            assert sess.modified or "token" in sess


class TestAuthenticationBypass:
    """Test protection against authentication bypass."""

    def test_cannot_access_app_without_session(self, client):
        """Test cannot access app without session token."""
        response = client.get("/app")
        assert response.status_code == 302
        assert "/login" in response.location

    def test_cannot_access_settings_without_session(self, client):
        """Test cannot access settings without session token."""
        response = client.get("/settings")
        assert response.status_code == 302
        assert "/login" in response.location

    def test_login_page_accessible_without_auth(self, client):
        """Test login page is accessible without authentication."""
        response = client.get("/login")
        assert response.status_code == 200

    def test_authenticated_routes_require_token_in_session(self, client):
        """Test authenticated routes check for token in session."""
        with client.session_transaction() as sess:
            sess["user"] = {"id": "user1"}

        response = client.get("/app")
        assert response.status_code == 302
        assert "/login" in response.location


class TestServerAddressSecurity:
    """Test server address security."""

    def test_set_server_strips_trailing_slash(self, client):
        """Test server address strips trailing slash to prevent injection."""
        client.post("/session/server", json={"server_address": "https://example.com/"})

        with client.session_transaction() as sess:
            assert sess["server_address"] == "https://example.com"

    def test_set_server_rejects_empty_address(self, client):
        """Test server address rejects empty values."""
        response = client.post("/session/server", json={"server_address": ""})
        assert response.status_code == 400

    def test_set_server_rejects_whitespace(self, client):
        """Test server address rejects whitespace-only values."""
        response = client.post("/session/server", json={"server_address": "   "})
        assert response.status_code == 400

    def test_set_server_rejects_non_http_scheme(self, client):
        """Test server address rejects unsafe URI schemes."""
        response = client.post(
            "/session/server", json={"server_address": "javascript:alert(1)"}
        )
        assert response.status_code == 400

    def test_set_server_strips_api_path(self, client):
        """Test server address normalizes API-prefixed URLs to their origin."""
        response = client.post(
            "/session/server",
            json={"server_address": "https://example.com/api/v1/"},
        )

        assert response.status_code == 200
        assert response.json["server_address"] == "https://example.com"

        with client.session_transaction() as sess:
            assert sess["server_address"] == "https://example.com"

    def test_server_address_stored_in_session_only(self, client):
        """Test server address is stored in session, not exposed."""
        client.post(
            "/session/server",
            json={"server_address": "https://example.net"},
        )

        with client.session_transaction() as sess:
            assert sess["server_address"] == "https://example.net"

    def test_get_server_returns_session_value(self, authenticated_client):
        """Test get server returns value from session."""
        response = authenticated_client.get("/session/server")
        assert response.status_code == 200
        assert response.json["server_address"] == "https://example.com"


class TestCSPNonceGeneration:
    """Test CSP nonce generation for security."""

    def test_csp_nonce_generated_per_request(self, client):
        """Test CSP nonce is generated for each request."""
        response = client.get("/login")
        assert "'nonce-" in response.headers["Content-Security-Policy"]

    def test_csp_nonce_available_in_context(self, client):
        """Test CSP nonce is available in request context."""
        with client.application.test_request_context("/"):
            from flask import g

            client.application.preprocess_request()
            assert hasattr(g, "csp_nonce")
            assert len(g.csp_nonce) > 0


class TestSessionPersistence:
    """Test session persistence security."""

    def test_session_marked_permanent_on_login(self, client):
        """Test session is marked as permanent on login."""
        client.post(
            "/session/login",
            json={
                "token": "test-token",
                "user": {"id": "user1"},
                "server_address": "https://example.com",
            },
        )

        with client.session_transaction() as sess:
            assert sess.permanent is True

    def test_session_lifetime_respected(self, app):
        """Test session lifetime configuration is respected."""
        lifetime = app.config["PERMANENT_SESSION_LIFETIME"]
        assert lifetime > 0
        one_week = 604800
        assert lifetime <= one_week


class TestInputValidation:
    """Test input validation for security."""

    def test_session_login_validates_json_content_type(self, client):
        """Test session login validates content type."""
        response = client.post(
            "/session/login",
            data="token=test",
            content_type="application/x-www-form-urlencoded",
        )
        assert response.status_code in [400, 415]

    def test_session_login_handles_malformed_json(self, client):
        """Test session login handles malformed JSON."""
        response = client.post(
            "/session/login", data='{"invalid json', content_type="application/json"
        )
        assert response.status_code in [400, 500]

    def test_session_set_server_validates_json(self, client):
        """Test set server validates JSON input."""
        response = client.post(
            "/session/server", data="invalid", content_type="application/json"
        )
        assert response.status_code in [400, 500]


class TestForceLogout:
    """Test force logout functionality."""

    def test_force_logout_clears_session(self, authenticated_client):
        """Test force_logout parameter clears session."""
        response = authenticated_client.get("/login?force_logout=1")
        assert response.status_code == 302

        with authenticated_client.session_transaction() as sess:
            assert "token" not in sess

    def test_force_logout_redirects_to_clean_url(self, authenticated_client):
        """Test force_logout redirects to clean login URL."""
        response = authenticated_client.get("/login?force_logout=1")
        assert response.status_code == 302
        assert "force_logout" not in response.location
        assert "/login" in response.location

    def test_force_logout_only_on_specific_parameter(self, authenticated_client):
        """Test force_logout only triggers with specific parameter value."""
        response = authenticated_client.get("/login?force_logout=0")
        assert response.status_code == 302
        assert "/app" in response.location

        with authenticated_client.session_transaction() as sess:
            assert "token" in sess
