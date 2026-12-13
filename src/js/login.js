/**
 * Login page logic for the static Plexichat client.
 *
 * Responsibilities:
 *  - Restore saved server URL from localStorage and auto-probe capabilities
 *  - Show/hide access-token field, OAuth buttons based on server capabilities
 *  - Handle login form (username + password → cookie)
 *  - Handle 2FA challenge flow
 *  - Redirect to /app.html if already authenticated
 */
import "./api";
import "./state";
import {
  readSessionStorage,
  readStorage,
  removeSessionStorage,
  writeSessionStorage,
  writeStorage,
} from "./storage.js";

document.addEventListener("DOMContentLoaded", initLoginPage);

// ─── state ────────────────────────────────────────────────────────────────────
let _challengeToken = null;
let _capabilityDebounce = null;

/**
 * OAuth authorization URLs come from the server, but they are handed straight
 * to `window.location.href`. A `javascript:` (or `data:`) URL would execute in
 * the login page's origin, so allow only absolute http(s) URLs. Control
 * characters can be stripped by the URL parser to smuggle a scheme, embedded
 * credentials (`https://trusted.example@evil.example/...`) produce look-alike
 * links that navigate somewhere other than the host the user sees, and
 * protocol-relative (`//host`) or backslash authority forms inherit/obscure
 * the real destination — reject all of them. The authorization provider is
 * legitimately cross-origin, so the origin itself is not restricted here.
 * @param {unknown} value
 * @returns {boolean}
 */
function isSafeRedirectUrl(value) {
  try {
    const text = String(value);
    // Control characters (and DEL) can be stripped by the URL parser to
    // smuggle a scheme past the checks below, so reject them outright.
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return false;
    }
    // In "special" schemes (http/https) the URL parser treats a backslash as
    // a slash, so `\` can build a protocol-relative/authority form that hides
    // the real host (e.g. `\evil.example`, `/\evil.example`,
    // `https:\evil.example`). Legitimate OAuth URLs never need a raw
    // backslash, so reject any occurrence.
    if (text.includes("\\")) return false;
    // The authorization URL must be absolute with an explicit http(s) scheme.
    // A protocol-relative `//host` would silently inherit the login page's
    // scheme and navigate off-site, so reject it. Requiring a leading scheme
    // also rejects opaque path/relative values that a base URL would otherwise
    // resolve against the login origin.
    if (text.startsWith("//")) return false;
    if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(text)) return false;
    // Parse as an absolute URL with no base, so a relative input can never be
    // reinterpreted against the login page's origin.
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    // An absolute URL whose path starts with `//` normalizes to a
    // protocol-relative authority when re-parsed (the same form the OAuth
    // callback gate rejects), so refuse it here too as defense in depth.
    if (url.pathname.startsWith("//")) return false;
    return true;
  } catch {
    return false;
  }
}

const MAX_SERVER_URL_LENGTH = 2048;

/**
 * True for a value that may seed the API server address. This mirrors the
 * checks config-bootstrap.js / app/boot-config.js apply to the same config and
 * stored values: http(s) only, an explicit host, no embedded credentials, no
 * control characters, no protocol-relative / backslash authority and a bounded
 * length. login.js used to read the *raw* PLEXICHAT_CONFIG.serverUrl (and raw
 * stored values), so a tampered/injected config or poisoned storage could send
 * the login POST — including the username and password in its body — to an
 * attacker origin. The API-layer fetch gate only withholds ambient cookies for
 * cross-origin targets; it cannot protect a secret placed in the request body,
 * so the address must be validated before it becomes the API base.
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidServerAddress(value) {
  if (typeof value !== "string") return false;
  const candidate = value.trim();
  if (!candidate || candidate.length > MAX_SERVER_URL_LENGTH) return false;
  if (/^[\\/]{2}/.test(candidate)) return false;
  for (let i = 0; i < candidate.length; i += 1) {
    const code = candidate.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  // The URL parser treats a backslash as a slash for http(s), so it can build
  // an authority form that hides the real host (`https:\evil.example`).
  // Legitimate server addresses never need one.
  if (candidate.includes("\\")) return false;
  try {
    const base = (window.location && window.location.href)
      ? window.location.href
      : "https://localhost/";
    const parsed = new URL(candidate, base);
    return (parsed.protocol === "http:" || parsed.protocol === "https:")
      && !!parsed.hostname && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Validate and normalize a server address into an absolute API base. Returns
 * null for anything unsafe so callers fail closed before initializing the API
 * client or persisting the address to storage.
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizeServerAddress(value) {
  if (!isValidServerAddress(value)) return null;
  let base = value.trim().replace(/\/$/, "");
  if (!/^https?:\/\//i.test(base)) base = "https://" + base;
  // Re-check the normalized absolute form: values such as `https:host` pass the
  // relative check but are not valid absolute bases.
  if (!/^https?:\/\//i.test(base) || !isValidServerAddress(base)) return null;
  return base;
}

/** First valid server address from storage, or "" when none/poisoned. */
function firstValidStoredServerAddress() {
  for (const value of [
    readStorage("plexichat_server_url"),
    readStorage("plexichat_server_address"),
  ]) {
    if (isValidServerAddress(value)) return String(value).trim();
  }
  return "";
}

// ─── init ─────────────────────────────────────────────────────────────────────
async function initLoginPage() {
  const serverInput = document.getElementById("server-address");
  const serverGroup = document.getElementById("server-address-group");

  // Read runtime config (public/config.js, served by Nginx, no rebuild needed).
  // Never trust the raw injected value: validate it before it is displayed,
  // persisted, or used as an API base (a protocol-relative / credentialed
  // value could otherwise exfiltrate the login POST body).
  const cfg = window.PLEXICHAT_CONFIG || {};
  const configuredUrl = isValidServerAddress(cfg.serverUrl)
    ? String(cfg.serverUrl).trim()
    : "";
  const hideField = cfg.hideServerField === true;

  // Priority: config.js serverUrl > localStorage saved value
  // (plexichat_server_url is the current key; plexichat_server_address is
  // the legacy fallback so an old saved address still restores).
  const saved = firstValidStoredServerAddress();
  const initial = configuredUrl || saved;

  if (serverInput) serverInput.value = initial;

  // When a server URL is locked in config, save it and hide the field
  if (configuredUrl) {
    writeStorage("plexichat_server_url", configuredUrl);
  }
  if (serverGroup && hideField) {
    serverGroup.style.display = "none";
  }

  // Wire form handlers
  document.getElementById("login-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    handleLoginSubmit();
  });
  document.getElementById("twofa-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    handleTwoFaSubmit();
  });
  document.getElementById("twofa-back-btn")?.addEventListener("click", () => {
    showSection("login-section");
  });

  // Password visibility toggle. index.html ships the toggle button, but
  // login.js never wired it, so clicking the eye did nothing (the register and
  // reset-password pages both handle theirs). Swap the input type and the
  // icon/label, and keep focus on the toggle: otherwise some browsers drop it
  // to <body> after the type change, leaving keyboard users with a dead
  // Space/Enter target.
  document.querySelectorAll(".toggle-password").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-target");
      const target = targetId ? document.getElementById(targetId) : null;
      if (!target) return;
      const isPassword = target.type === "password";
      target.type = isPassword ? "text" : "password";
      btn.querySelector(".eye-icon")?.classList.toggle("hidden", isPassword);
      btn.querySelector(".eye-off-icon")?.classList.toggle("hidden", !isPassword);
      btn.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
      // Pressed state must track visibility too, as the bot-token
      // Reveal toggle does: aria-pressed is the machine-readable cue
      // that the secret is currently on screen.
      btn.setAttribute("aria-pressed", String(isPassword));
      btn.focus();
    });
  });

  // M1: an OAuth sign-in that requires 2FA parked its challenge token here
  // (see entry-oauth-callback.js). Resume that flow by opening the 2FA step
  // with the challenge ready instead of forcing a re-login.
  const oauthChallenge = readSessionStorage("plexichat_oauth_challenge_token");
  if (oauthChallenge) {
    removeSessionStorage("plexichat_oauth_challenge_token");
    _challengeToken = oauthChallenge;
    showSection("twofa-section");
    showStatus("Enter your 2FA code to finish signing in.", "info");
  }

  // Auto-probe on server URL change (debounced)
  if (serverInput) {
    serverInput.addEventListener("input", () => {
      clearTimeout(_capabilityDebounce);
      setServerDot("checking");
      _capabilityDebounce = setTimeout(
        () => probeServer(serverInput.value.trim()),
        600,
      );
    });
  }

  // Probe immediately if we have a saved URL
  const initialUrl = serverInput?.value.trim() || "";
  if (initialUrl) {
    setServerDot("checking");
    await probeServer(initialUrl);
  }

  // Check if already logged in (after we've pointed PlexiAPI at the right server)
  if (initialUrl) {
    try {
      const authed = await window.PlexiAPI.isAuthenticated();
      if (authed) {
        window.location.href = "/app.html";
        return;
      }
    } catch {
      /* not logged in */
    }
  }
}

// ─── server capability probe ──────────────────────────────────────────────────
async function probeServer(url) {
  if (!url) {
    setServerDot(""); // neutral
    return;
  }

  // Normalise URL
  let base = url.replace(/\/$/, "");
  if (!base.startsWith("http")) base = "https://" + base;

  window.PlexiAPI.init(base, null);

  try {
    // Hit the lightweight capabilities endpoint — no auth required
    const caps = await window.PlexiAPI.request(
      "GET",
      "/capabilities",
      null,
      false,
    );

    if (caps && !caps.error) {
      setServerDot("ok", caps.server_version || "");

      // Access-token field (capability key is access_token_required)
      const needsToken = caps.access_token_required === true;
      const tokenGroup = document.getElementById("access-token-group");
      if (tokenGroup) tokenGroup.classList.toggle("hidden", !needsToken);
      // A `required` control inside the hidden group cannot be focused, so the
      // browser refuses to submit at all ("An invalid form control with
      // name='access_token' is not focusable") and no login request is made.
      // Keep the requirement and the field in step with its visibility.
      const tokenInput = document.getElementById("access-token");
      if (tokenInput) {
        tokenInput.required = needsToken;
        tokenInput.disabled = !needsToken;
      }

      // Passkey button — only show when the server reports it as enabled
      const passkeyEnabled = caps.passkey_enabled === true;
      const passkeyBtn = document.getElementById("passkey-login-btn");
      const passkeySep = document.getElementById("passkey-separator");
      if (passkeyBtn) passkeyBtn.style.display = passkeyEnabled ? "" : "none";
      if (passkeySep) passkeySep.style.display = passkeyEnabled ? "" : "none";

      // OAuth buttons — only the providers explicitly enabled are shown
      const oauthProviders = caps.oauth_providers || {};
      showOAuthButtons(oauthProviders, base);
    } else {
      setServerDot("err", "unreachable");
    }
  } catch {
    setServerDot("err", "unreachable");
  }
}

function setServerDot(state, tooltip = "") {
  const dot = document.getElementById("server-status-dot");
  if (!dot) return;
  dot.className = "server-status-dot" + (state ? " " + state : "");
  dot.title = tooltip;
}

function showOAuthButtons(providers, base) {
  const oauthContainer = document.getElementById("oauth-container");
  const oauthSep = document.getElementById("oauth-separator");
  let anyVisible = false;

  ["google", "github", "microsoft"].forEach((provider) => {
    const btn = document.getElementById("oauth-" + provider);
    if (!btn) return;
    const enabled = providers[provider] === true;
    btn.style.display = enabled ? "" : "none";
    if (enabled) {
      anyVisible = true;
      btn.onclick = (e) => {
        e.preventDefault();
        startOAuth(provider, base);
      };
    }
  });

  if (oauthContainer) oauthContainer.style.display = anyVisible ? "" : "none";
  if (oauthSep) oauthSep.style.display = anyVisible ? "" : "none";
}

function base64urlEncode(bytes) {
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Generate a PKCE code pair client-side (RFC 7636): the verifier is a
 * secret only this browser ever holds; the server receives just the
 * S256 challenge.
 */
async function generatePkcePair() {
  const random = new Uint8Array(32); // -> 43-char base64url verifier
  crypto.getRandomValues(random);
  const verifier = base64urlEncode(random);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: base64urlEncode(new Uint8Array(digest)) };
}

async function startOAuth(provider) {
  const redirectUri = window.location.origin + "/oauth-callback.html";
  writeStorage("plexichat_oauth_provider", provider);
  writeStorage("plexichat_oauth_redirect_uri", redirectUri);

  // SECURITY: generate the PKCE verifier here so the server never sees the
  // secret half of the pair (code interception defense per RFC 7636).
  const pkce = await generatePkcePair();

  const result = await window.PlexiAPI.request(
    "GET",
    `/auth/oauth/${provider}/login?redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&code_challenge=${encodeURIComponent(pkce.challenge)}` +
      `&code_challenge_method=S256`,
    null,
    false,
  );

  if (result.error) {
    showStatus(result.error.message || "OAuth init failed");
    return;
  }
  // Keep the verifier in sessionStorage (cleared when the tab closes) — it
  // must be presented at the OAuth callback. The server never sees it; it
  // receives only the S256 challenge sent with the request above.
  // Blocked storage used to throw here, so the provider redirect never
  // happened and the click looked like a dead button. The verifier cannot be
  // reconstructed at the callback, so say why instead of bouncing the user
  // through the provider to a generic failure.
  if (!writeSessionStorage("plexichat_oauth_code_verifier", pkce.verifier)) {
    showStatus(
      "This browser blocks storage, so sign-in cannot finish. Enable storage and retry.",
      "error",
    );
    return;
  }
  const authorizationUrl = result.url || result.auth_url;
  if (authorizationUrl) {
    if (!isSafeRedirectUrl(authorizationUrl)) {
      showStatus("OAuth provider returned an invalid redirect URL");
      return;
    }
    window.location.href = authorizationUrl;
  }
}

// ─── field-level validation feedback ──────────────────────────────────────────
// The form-level status banner alone does not tell a keyboard or screen-reader
// user *which* control to correct. A client-side failure now also flags the
// offending control (aria-invalid), shows a visible inline message tied to it
// via aria-describedby, and moves focus there. Inline copy is deliberately more
// specific than the banner while describing the same failure.
const FIELD_ERROR_CLASS = "field-error";
const FIELD_ERROR_HANDLER = Symbol("pcxLoginFieldErrorHandler");
const fieldErrorId = (inputId) => `${inputId}-error`;

function detachFieldErrorHandler(element) {
  const handler = element && element[FIELD_ERROR_HANDLER];
  if (!handler) return;
  element.removeEventListener("input", handler);
  delete element[FIELD_ERROR_HANDLER];
}

function clearFieldError(input) {
  if (!input || !input.id) return;
  const id = fieldErrorId(input.id);
  document.getElementById(id)?.remove();
  input.removeAttribute("aria-invalid");
  const kept = (input.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter((token) => token && token !== id);
  if (kept.length) input.setAttribute("aria-describedby", kept.join(" "));
  else input.removeAttribute("aria-describedby");
  detachFieldErrorHandler(input);
}

// Drop every inline error, invalid flag and correction listener from a previous
// attempt so stale feedback cannot survive a retry or a section change.
function clearFieldErrors() {
  const errors = Array.from(document.querySelectorAll(`.${FIELD_ERROR_CLASS}`));
  const ids = errors.map((el) => el.id).filter(Boolean);
  errors.forEach((el) => el.remove());
  document.querySelectorAll("[aria-invalid='true']").forEach((el) => {
    el.removeAttribute("aria-invalid");
    detachFieldErrorHandler(el);
  });
  ids.forEach((id) => {
    const inputId = id.endsWith("-error") ? id.slice(0, -"-error".length) : id;
    detachFieldErrorHandler(document.getElementById(inputId));
  });
  if (!ids.length) return;
  document.querySelectorAll("[aria-describedby]").forEach((el) => {
    const kept = (el.getAttribute("aria-describedby") || "")
      .split(/\s+/)
      .filter((id) => id && !ids.includes(id));
    if (kept.length) el.setAttribute("aria-describedby", kept.join(" "));
    else el.removeAttribute("aria-describedby");
  });
}

function showFieldError(inputId, message, { focus = true } = {}) {
  const input = document.getElementById(inputId);
  if (!input) return;
  // Re-flagging an already invalid field must not stack listeners or messages.
  clearFieldError(input);
  const id = fieldErrorId(inputId);
  let error = document.getElementById(id);
  if (!error) {
    error = document.createElement("small");
    error.id = id;
    error.className = FIELD_ERROR_CLASS;
    error.setAttribute("role", "alert");
    const group = input.closest(".form-group") || input.parentElement;
    if (group) group.appendChild(error);
    else if (input.parentNode) input.parentNode.insertBefore(error, input.nextSibling);
  }
  error.textContent = message;
  input.setAttribute("aria-invalid", "true");
  const describedBy = (input.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter(Boolean);
  if (!describedBy.includes(id)) describedBy.push(id);
  input.setAttribute("aria-describedby", describedBy.join(" "));
  if (focus) input.focus();

  // A corrected value stops reading as invalid immediately instead of waiting
  // for the next submit to clear a stale inline error.
  const onCorrection = () => {
    if (input.getAttribute("aria-invalid") === "true") clearFieldError(input);
  };
  input[FIELD_ERROR_HANDLER] = onCorrection;
  input.addEventListener("input", onCorrection);
}

// ─── login form ───────────────────────────────────────────────────────────────
async function handleLoginSubmit() {
  clearFieldErrors();
  const serverInput = document.getElementById("server-address");
  const url = (serverInput?.value || "").trim();

  if (!url) {
    showStatus("Please enter a server address");
    showFieldError("server-address", "Please enter a server address");
    return;
  }

  // Fail closed on a malformed/poisoned address before it reaches the API
  // client or localStorage. The login body carries the password, so it must
  // never be sent to a host chosen by an injected config or a tampered field.
  const base = normalizeServerAddress(url);
  if (!base) {
    showStatus("Please enter a valid server address");
    showFieldError(
      "server-address",
      "Enter a full http:// or https:// address (for example https://api.plexichat.com).",
    );
    return;
  }

  window.PlexiAPI.init(base, null);
  writeStorage("plexichat_server_url", base);

  const username = document.getElementById("username")?.value?.trim();
  const password = document.getElementById("password")?.value;
  const accessToken = document.getElementById("access-token")?.value?.trim();

  if (!username || !password) {
    showStatus("Username and password are required");
    // Flag both missing credentials so neither is left ambiguous, then send
    // focus to the first invalid one instead of the submit button.
    if (!username) showFieldError("username", "Enter your username", { focus: false });
    if (!password) showFieldError("password", "Enter your password", { focus: false });
    document.getElementById(username ? "password" : "username")?.focus();
    return;
  }

  setSubmitLoading(true, "login-form", "Signing in…");

  try {
    // SECURITY/CONTRACT: the server middleware requires the access token as
    // an X-API-Access-Token header — sending it in the JSON body is ignored,
    // so register it with the API client (which attaches the header).
    // Capture any previously persisted token first so a failed attempt can
    // restore it instead of wiping an unrelated still-valid value.
    const priorAccessToken = window.PlexiAPI._getAccessToken();
    if (accessToken) window.PlexiAPI._setAccessToken(accessToken);

    const result = await window.PlexiAPI.request(
      "POST",
      "/auth/login",
      { username, password },
      false,
    );

    if (result.error) {
      // Only touch the slot when this form actually overwrote it, and then
      // restore the prior value rather than clearing it unconditionally.
      if (accessToken) window.PlexiAPI._setAccessToken(priorAccessToken);
      const message = result.error.message || "Login failed";
      showStatus(message);
      // A server rejection only wrote to the banner: focus stayed on the
      // re-enabled submit button and no field was identified as the one to
      // fix, unlike every client-side path above (WCAG 3.3.1; the register
      // page now flags its failing fields the same way). The route's only
      // 401 is "Invalid credentials", deliberately indistinguishable
      // between a bad username, a bad password and locked/disabled/
      // unverified account state, so flag both credential fields -- as
      // the empty-credentials path above already does -- and focus the
      // first, rather than singling out a field that may be correct. A
      // 400 (device-fingerprint validation), 422, 429, 500, code 0 or
      // anything unattributed stays banner-only.
      if (result.error.code === 401) {
        showFieldError("username", message, { focus: false });
        showFieldError("password", message, { focus: false });
        document.getElementById("username")?.focus();
      }
      return;
    }

    if (result.status === "two_factor_required") {
      _challengeToken = result.challenge_token;
      showSection("twofa-section");
      document.getElementById("twofa-code")?.focus();
      return;
    }

    // The server returns a bearer SESSION token; store it ONLY in the bearer
    // slot. The X-API-Access-Token header is validated against API access
    // tokens, so putting the session token there would 401 every call when
    // access_token_required=true (and clobber the user-entered access token).
    if (result.token) {
      window.PlexiAPI.token = result.token;
    }

    window.location.href = "/app.html";
  } catch (err) {
    showStatus("Network error: " + (err.message || err));
  } finally {
    setSubmitLoading(false, "login-form", "Sign In");
  }
}

// ─── 2FA form ─────────────────────────────────────────────────────────────────
async function handleTwoFaSubmit() {
  clearFieldErrors();
  // A backup code is displayed as XXXX-XXXX and users often paste TOTP digits
  // with a space. The server's code field is capped at 8 characters, so drop
  // the separators here rather than silently truncating the pasted value at
  // the input (see #twofa-code in index.html).
  const code = (document.getElementById("twofa-code")?.value || "")
    .trim()
    .replace(/[\s-]+/g, "");
  if (!code) {
    showStatus("Enter your 2FA code");
    showFieldError(
      "twofa-code",
      "Enter the code from your authenticator app or a backup code.",
    );
    return;
  }

  setSubmitLoading(true, "twofa-form", "Verifying…");

  try {
    const result = await window.PlexiAPI.request(
      "POST",
      "/auth/2fa",
      {
        code,
        challenge_token: _challengeToken,
      },
      false,
    );

    if (result.error) {
      const message = result.error.message || "2FA failed";
      showStatus(message);
      // A rejected code is a single-field error: flag the code control, tie
      // the message to it inline and hand focus back to it, matching the
      // empty-code path and the login form's field-error convention (WCAG
      // 3.3.1). Without this, focus stays on Verify and the rejection is only
      // in the form-level banner, so keyboard/screen-reader users cannot tell
      // which control to correct.
      showFieldError("twofa-code", message);
      return;
    }

    // SECURITY: the completed 2FA response carries the bearer session token —
    // store it ONLY in the bearer slot (see handleLoginSubmit); the
    // X-API-Access-Token slot keeps the API access token registered earlier.
    if (result.token) {
      window.PlexiAPI.token = result.token;
    }

    window.location.href = "/app.html";
  } catch (err) {
    showStatus("Network error: " + (err.message || err));
  } finally {
    setSubmitLoading(false, "twofa-form", "Verify");
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────
function showStatus(message, type = "error") {
  const el = document.getElementById("status-message");
  if (!el) return;
  el.textContent = message;
  el.className = "status-message " + type;
  el.classList.remove("hidden");
}

function showSection(id) {
  // A failure in one step must not leave an inline error pointing at a control
  // that is about to be hidden by the other step.
  clearFieldErrors();
  ["login-section", "twofa-section"].forEach((s) => {
    const el = document.getElementById(s);
    if (el) el.classList.toggle("hidden", s !== id);
  });
}

function setSubmitLoading(loading, formId, label) {
  const btn = document.querySelector(`#${formId} [type="submit"]`);
  if (!btn) return;
  const form = document.getElementById?.(formId);
  if (loading) form?.setAttribute?.('aria-busy', 'true');
  else form?.removeAttribute?.('aria-busy');
  btn.disabled = loading;
  if (loading) {
    btn.dataset.originalText = btn.textContent;
    btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 28 28"><g style="transform-origin:14px 14px;animation:pcx-orbit 1.8s cubic-bezier(0.4,0,0.6,1) infinite"><path d="M7 9 C10.5 4.5 17.5 4.5 21 9" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M21 19 C17.5 23.5 10.5 23.5 7 19" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/><circle cx="7" cy="14" r="2" fill="currentColor" opacity=".7"/><circle cx="21" cy="14" r="2" fill="currentColor" opacity=".7"/></g><circle cx="14" cy="14" r="3" fill="currentColor" opacity=".5"/></svg></span> ' + (label || '');
  } else {
    btn.innerHTML = btn.dataset.originalText || label || 'Submit';
  }
}

window.PlexiLogin = {
  initLoginPage,
  handleLoginSubmit,
  handleTwoFaSubmit,
  isSafeRedirectUrl,
  isValidServerAddress,
  normalizeServerAddress,
};
