# Security Policy — Plexichat Client

**Last updated:** 2025-01

## Reporting Vulnerabilities

If you discover a security vulnerability in Plexichat Client, please report it privately via:
- **Email:** security@plexichat.com

**Do not** file public issues for security vulnerabilities.

## Architecture Overview

Plexichat Client is a Flask-based web frontend that serves HTML templates and manages user sessions. JavaScript in the browser makes direct API calls to the Plexichat server via REST and WebSocket.

### Trust Boundaries

| Boundary | Description |
|----------|-------------|
| **Public (no session)** | Login, register, forgot/reset password pages |
| **Authenticated (session cookie)** | App page, settings, WebSocket connection |
| **OAuth flow** | Redirect-based OAuth with state verification and PKCE |

## Security Controls

### SSRF Protection
- **Server address validation:** Backend addresses are validated against ALLOWED_SERVER_HOSTS and private IP ranges
- **DNS rebinding mitigation:** DNS cache TTL reduced to 30 seconds to minimize TOCTOU window
- **IP resolution:** Hostnames are resolved to IPs before making backend requests
- **Hostname verification:** Host header is explicitly set to original hostname when using resolved IP

### CSRF Protection
- **SameSite=Lax cookies:** Session cookies use Lax mode to prevent CSRF on state-changing requests
- **Origin/Referer validation:** State-changing endpoints verify Origin or Referer header matches allowed origins
- **Sec-Fetch-Site:** Falls back to Sec-Fetch-Site header when Origin/Referer are absent

### Content Security Policy
- **Strict CSP:** script-src uses nonces and hash-based allowlisting; no unsafe-inline or unsafe-eval
- **style-src:** Nonce-based inline styles; unsafe-inline restricted to style-src-attr only
- **connect-src:** Scoped to specific API/WebSocket origins
- **Report-only mode available:** Set csp_report_only for testing without blocking

### Session Security
- **HttpOnly cookies:** Session and token cookies are not accessible to JavaScript
- **Secure flag:** Dynamically set based on request scheme (HTTPS detection)
- **Session token validation:** Tokens are validated for length and control characters before storage

## Configuration Hardening

### Production Checklist
- [ ] Set SECRET_KEY environment variable (persistent, cryptographically random)
- [ ] Set CLIENT_PUBLIC_ORIGIN to the public URL of the client
- [ ] Configure ALLOWED_SERVER_HOSTS to restrict which backends can be used
- [ ] Set ALLOW_PRIVATE_SERVER_ADDRESS=false (default) unless needed for development
- [ ] Enable TLS termination
- [ ] Set DEBUG=false
- [ ] Review CSP connect-src origins in config.py

## Known Limitations

1. **DNS rebinding:** While the 30-second TTL mitigates the window, a determined attacker could still exploit DNS rebinding within that window. Full mitigation requires server-side IP validation on every outbound request.
2. **Bundle endpoint:** The /bundle/ endpoint strips ES6 imports via regex, which is best-effort and may not handle all edge cases.
3. **OAuth error messages:** OAuth failure paths may include error details in redirect URLs that could leak information to the browser history.

## Changelog

| Date | Change |
|------|--------|
| 2025-01 | Reduced DNS cache TTL from 5 minutes to 30 seconds to mitigate DNS rebinding SSRF |
