/**
 * Register page logic for the Plexichat static web client.
 *
 * Responsibilities:
 *   - Pre-fill the server URL from PLEXICHAT_CONFIG / localStorage
 *   - Hide the server field when hideServerField is locked in config
 *   - Live-validate the password against the strength requirements
 *   - Probe server capabilities (access_token_required, age_gate, passkey)
 *     and show/hide the matching fields
 *   - Handle the registration form submit -> PlexiAPI.register()
 *   - On success, redirect to /app.html (server sets the session cookie)
 *
 * Mirrors the structure of login.js so both pages behave consistently.
 */
import "./api";
import "./state";

document.addEventListener("DOMContentLoaded", initRegisterPage);

// ─── state ────────────────────────────────────────────────────────────────────
let _capabilityDebounce = null;
let _passwordValue = "";

const MAX_SERVER_URL_LENGTH = 2048;

// Mirrors the server's hard password floor (``_ABSOLUTE_MIN_PASSWORD_LENGTH``
// in src/core/auth/passwords.py, which config may raise but never lower). The
// meter and the submit check used to ask for 8, so an 8-11 character password
// satisfied every visible requirement and was then refused by the API.
const PASSWORD_MIN_LENGTH = 12;

// Mirrors the server's default ``authentication.accounts.username_pattern``
// and its reserved-name list, so an unusable username is caught on the form
// instead of coming back as an opaque "Request validation failed".
const USERNAME_PATTERN = /^[A-Za-z0-9_]+$/;
const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "system",
  "bot",
  "api",
  "root",
  "null",
  "undefined",
]);

/**
 * True for a value that may seed the API server address. Mirrors the gate
 * login.js applies to the same config/stored values: http(s) only, an explicit
 * host, no embedded credentials, no control characters, no protocol-relative /
 * backslash authority and a bounded length. register.js used to seed the API
 * base from the *raw* PLEXICHAT_CONFIG.serverUrl, raw stored values and the
 * field value with only a `startsWith("http")` check, so `//attacker.example`
 * became `https:////attacker.example` and the registration POST — carrying the
 * new account's email and password in its body — went to the attacker origin.
 * The API fetch gate strips ambient cookies cross-origin but cannot protect a
 * secret in the request body, so the address must be validated at the source.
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
 * client, posting credentials or persisting the address to storage.
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizeServerAddress(value) {
  if (!isValidServerAddress(value)) return null;
  let base = value.trim().replace(/\/$/, "");
  if (!/^https?:\/\//i.test(base)) base = "https://" + base;
  if (!/^https?:\/\//i.test(base) || !isValidServerAddress(base)) return null;
  return base;
}

/** First valid stored server address, or "" when none/poisoned. */
function firstValidStoredServerAddress() {
  for (const value of [
    readStored("plexichat_server_url"),
    readStored("plexichat_server_address"),
  ]) {
    if (isValidServerAddress(value)) return String(value).trim();
  }
  return "";
}

// ─── init ─────────────────────────────────────────────────────────────────────
async function initRegisterPage() {
  const serverInput = document.getElementById("server-address");
  const serverGroup = document.getElementById("server-address-group");
  const passwordInput = document.getElementById("password");
  const confirmInput = document.getElementById("confirm-password");
  const form = document.getElementById("register-form");

  const cfg = window.PLEXICHAT_CONFIG || {};
  // Never trust the raw injected value: validate before displaying, persisting
  // or using it as an API base (see isValidServerAddress).
  const configuredUrl = isValidServerAddress(cfg.serverUrl)
    ? String(cfg.serverUrl).trim()
    : "";
  const hideField = cfg.hideServerField === true;

  // Priority: config.js serverUrl > localStorage saved value. Both are
  // validated so a poisoned stored address cannot survive a reload.
  const saved = firstValidStoredServerAddress();
  const initial = configuredUrl || saved;

  if (serverInput) {
    serverInput.value = initial;
    serverInput.placeholder = serverInput.placeholder || "https://api.plexichat.com";
  }

  if (configuredUrl) {
    writeStored("plexichat_server_url", configuredUrl);
  }
  if (serverGroup && hideField) {
    serverGroup.style.display = "none";
  }

  applyVersionBadge();

  // Wire form handlers
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      handleRegisterSubmit();
    });
  }

  // The requirement rows and the confirm-match nodes are static for this page.
  // Resolve them once here instead of on every keystroke: the input handlers
  // below used to re-run querySelector(All) for the same elements on each
  // input event, which is measurable when a password is typed character by
  // character.
  const requirementRows = Array.from(
    document.querySelectorAll("#password-requirements .requirement"),
  ).map((row) => ({ row, key: row.dataset.req }));
  // The requirement list is also the password-strength meter: resolve it once
  // so its live ARIA value can be updated on each keystroke without re-querying.
  const requirementsMeter = document.getElementById("password-requirements");
  const confirmMatchEls = {
    group: document.getElementById("confirm-password-group"),
    hint: document.querySelector("#confirm-password-group .hint"),
  };

  // Password requirements - live update as the user types
  if (passwordInput) {
    passwordInput.addEventListener("input", () => {
      _passwordValue = passwordInput.value;
      updatePasswordRequirements(_passwordValue, requirementRows, requirementsMeter);
      if (confirmInput && confirmInput.value) {
        validatePasswordMatch(passwordInput, confirmInput, confirmMatchEls);
      }
    });
    updatePasswordRequirements("", requirementRows, requirementsMeter);
  }
  if (confirmInput) {
    confirmInput.addEventListener("input", () => {
      validatePasswordMatch(passwordInput, confirmInput, confirmMatchEls);
    });
  }

  // Toggle show/hide for password fields
  document.querySelectorAll(".toggle-password").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-target");
      const target = document.getElementById(targetId);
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

  // Auto-probe on server URL change (debounced)
  if (serverInput) {
    serverInput.addEventListener("input", () => {
      clearTimeout(_capabilityDebounce);
      _capabilityDebounce = setTimeout(
        () => probeServer(serverInput.value.trim()),
        600,
      );
    });
  }

  // Probe immediately if we have a URL
  const initialUrl = (serverInput?.value || "").trim();
  if (initialUrl) {
    await probeServer(initialUrl);
  }
}

// ─── version badge ────────────────────────────────────────────────────────────
function applyVersionBadge() {
  const version = (window.PLEXICHAT_VERSION || "").trim();
  if (!version) return;
  const badge = document.querySelector(".version-badge");
  if (badge) badge.textContent = version;
  document
    .querySelectorAll("[data-version]")
    .forEach((el) => el.setAttribute("data-version", version));
}

// ─── password strength ───────────────────────────────────────────────────────
function checkPasswordRequirements(value) {
  return {
    length: value.length >= PASSWORD_MIN_LENGTH,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    digit: /[0-9]/.test(value),
    special: /[^A-Za-z0-9]/.test(value),
  };
}

function isPasswordStrong(value) {
  return Object.values(checkPasswordRequirements(value)).every(Boolean);
}

function updatePasswordRequirements(value, rows, meter) {
  const checks = checkPasswordRequirements(value);
  const targets = rows || Array.from(
    document.querySelectorAll("#password-requirements .requirement"),
  ).map((el) => ({ row: el, key: el.dataset.req }));
  let satisfied = 0;
  for (const { row, key } of targets) {
    const ok = Boolean(checks[key]);
    if (ok) satisfied += 1;
    // The check/cross icon is drawn from the .satisfied class by CSS
    // (`.requirement.satisfied .req-icon::before` in settings.css and
    // helpers.css). Writing innerHTML into every .req-icon here used to parse
    // five HTML fragments on every keystroke without changing the rendering.
    row.classList.toggle("satisfied", ok);
  }
  // The strength was previously conveyed only by colour/icons. Expose a
  // scalar value plus a text status so assistive tech can report it too.
  const meterEl = meter || document.getElementById("password-requirements");
  if (meterEl) {
    const max = targets.length;
    meterEl.setAttribute("role", "meter");
    meterEl.setAttribute("aria-valuemin", "0");
    meterEl.setAttribute("aria-valuemax", String(max));
    meterEl.setAttribute("aria-valuenow", String(satisfied));
    meterEl.setAttribute("aria-valuetext", `${satisfied} of ${max} password requirements met`);
  }
}

function validatePasswordMatch(passwordEl, confirmEl, elements) {
  const pw = passwordEl?.value || "";
  const cpw = confirmEl?.value || "";
  const group = elements ? elements.group : document.getElementById("confirm-password-group");
  if (!group) return;
  const hint = elements ? elements.hint : document.querySelector("#confirm-password-group .hint");
  if (cpw.length === 0) {
    group.classList.remove("mismatch", "match");
    if (hint) hint.textContent = "Re-enter the password to confirm";
    return;
  }
  const match = pw === cpw;
  group.classList.toggle("match", match);
  group.classList.toggle("mismatch", !match);
  if (hint) hint.textContent = match ? "Passwords match" : "Passwords do not match";
}

// ─── server capability probe ─────────────────────────────────────────────────
async function probeServer(url) {
  if (!url) {
    setServerDot("");
    return;
  }
  // The probe initializes the API client with this address, so fail closed on
  // an authority/credential/control-char value before handing it over.
  const base = normalizeServerAddress(url);
  if (!base) {
    setServerDot("err", "invalid address");
    return;
  }

  window.PlexiAPI.init(base, null);

  try {
    const caps = await window.PlexiAPI.request(
      "GET",
      "/capabilities",
      null,
      false,
    );
    if (caps && !caps.error) {
      setServerDot("ok", "");

      // Access token field
      const needsToken = caps.access_token_required === true;
      const tokenGroup = document.getElementById("access-token-group");
      if (tokenGroup) tokenGroup.classList.toggle("hidden", !needsToken);
      // A `required` control inside the hidden group cannot be focused, so the
      // browser refuses to submit at all ("An invalid form control with
      // name='access_token' is not focusable") and no register request is made.
      // Keep the requirement and the field in step with its visibility.
      const tokenInput = document.getElementById("access-token");
      if (tokenInput) {
        tokenInput.required = needsToken;
        tokenInput.disabled = !needsToken;
      }

      // Age gate mode (boolean checkbox vs DOB)
      const ageMode = caps.age_gate_mode || "none"; // "none" | "checkbox" | "dob"
      const checkboxContainer = document.getElementById("age-gate-container");
      const dobContainer = document.getElementById("dob-gate-container");
      if (checkboxContainer) {
        checkboxContainer.classList.toggle("hidden", ageMode !== "checkbox");
      }
      if (dobContainer) {
        dobContainer.classList.toggle("hidden", ageMode !== "dob");
      }

      // Optional: surface server version if returned
      if (caps.server_version) {
        setServerDot("ok", caps.server_version);
      }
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

// ─── register form ────────────────────────────────────────────────────────────
// Web storage can be refused (private browsing, policy, quota). The page still
// has to boot and submit, so both helpers swallow the refusal and the server
// address falls back to config.js or an empty field.
function readStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Best-effort persistence only.
  }
}

// ─── field-level validation feedback ──────────────────────────────────────────
// A form-level banner alone does not tell a keyboard or screen-reader user
// which control to fix. Each client-side validation failure now also marks the
// offending field invalid, shows an inline message tied to it with
// aria-describedby, and moves focus there. Messages reuse the same wording as
// the banner so the two never disagree.
const FIELD_ERROR_CLASS = "field-error";
const FIELD_ERROR_HANDLER = Symbol("pcxFieldErrorHandler");
const fieldErrorId = (inputId) => `${inputId}-error`;

function detachFieldErrorHandler(element) {
  const handler = element && element[FIELD_ERROR_HANDLER];
  if (!handler) return;
  element.removeEventListener("input", handler);
  delete element[FIELD_ERROR_HANDLER];
}

// Clear one field's inline message, aria-invalid flag and aria-describedby
// link, and detach its correction listener. Shared by the on-edit handler and
// the submit-time sweep so listeners cannot accumulate across attempts.
function clearFieldError(input) {
  if (!input || !input.id) return;
  const id = fieldErrorId(input.id);
  const error = document.getElementById(id);
  if (error) error.remove();
  input.removeAttribute("aria-invalid");
  const describedBy = (input.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter((token) => token && token !== id);
  if (describedBy.length) input.setAttribute("aria-describedby", describedBy.join(" "));
  else input.removeAttribute("aria-describedby");
  detachFieldErrorHandler(input);
}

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
  // Drop any flag/listener left by an earlier attempt before re-flagging.
  clearFieldError(input);
  const id = fieldErrorId(inputId);
  let error = document.getElementById(id);
  if (!error) {
    error = document.createElement("small");
    error.className = FIELD_ERROR_CLASS;
    error.id = id;
    const group = input.closest(".form-group") || input.parentElement;
    if (group) group.appendChild(error);
    else if (input.parentNode) input.parentNode.insertBefore(error, input.nextSibling);
  }
  // A linked error still needs to be announced when it appears. Without
  // role=alert / aria-live=assertive the inline text changes silently and a
  // screen reader is not told that validation failed (matches login.js).
  error.setAttribute("role", "alert");
  error.setAttribute("aria-live", "assertive");
  error.textContent = message;
  input.setAttribute("aria-invalid", "true");
  const describedBy = (input.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter(Boolean);
  if (!describedBy.includes(id)) describedBy.push(id);
  input.setAttribute("aria-describedby", describedBy.join(" "));
  if (focus) input.focus();

  // A corrected value must stop reading as invalid immediately; waiting for
  // the next submit leaves a stale inline error and aria-invalid on screen.
  const onCorrection = () => {
    if (input.getAttribute("aria-invalid") === "true") clearFieldError(input);
  };
  input[FIELD_ERROR_HANDLER] = onCorrection;
  input.addEventListener("input", onCorrection);
}

async function handleRegisterSubmit() {
  // Enter in a field fires submit even while the button is disabled, so the
  // disabled flag alone is not a re-entry fence (the forgot-password page
  // guards the same case). Without this check a second submit during the
  // in-flight request sent a duplicate registration POST, whose error (for
  // example "username taken") could paint over a signup that was succeeding.
  const submitButton = document.querySelector('#register-form [type="submit"]');
  if (submitButton?.disabled) return;
  clearFieldErrors();
  const serverInput = document.getElementById("server-address");
  const url = (serverInput?.value || "").trim();
  if (!url) {
    showStatus("Please enter a server address");
    showFieldError("server-address", "Please enter a server address");
    return;
  }
  // The registration body carries the new account's email and password.
  // Validate/normalize before the address reaches the API client or storage so
  // a tampered config, a poisoned stored value or a crafted field cannot ship
  // those credentials to an attacker origin.
  const base = normalizeServerAddress(url);
  if (!base) {
    showStatus("Please enter a valid server address");
    showFieldError("server-address", "Please enter a valid server address");
    return;
  }

  window.PlexiAPI.init(base, null);
  writeStored("plexichat_server_url", base);

  const username = document.getElementById("username")?.value?.trim() || "";
  const email = document.getElementById("email")?.value?.trim() || "";
  const password = document.getElementById("password")?.value || "";
  const confirm = document.getElementById("confirm-password")?.value || "";
  const accessToken =
    document.getElementById("access-token")?.value?.trim() || "";
  const ageVerified = document.getElementById("age-verified")?.checked;
  const dob = document.getElementById("dob")?.value || "";

  // Client-side validation
  if (username.length < 3 || username.length > 32) {
    showStatus("Username must be 3-32 characters");
    showFieldError("username", "Username must be 3-32 characters");
    return;
  }
  // The server accepts letters, digits and underscores only (its
  // ``username_pattern`` default) and refuses a short list of reserved names.
  // Posting anything else came back as an opaque "Request validation failed",
  // with nothing on screen pointing at the username.
  if (!USERNAME_PATTERN.test(username)) {
    const message = "Username can only contain letters, numbers, and underscores";
    showStatus(message);
    showFieldError("username", message);
    return;
  }
  if (RESERVED_USERNAMES.has(username.toLowerCase())) {
    const message = "This username is reserved";
    showStatus(message);
    showFieldError("username", message);
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showStatus("Please enter a valid email address");
    showFieldError("email", "Please enter a valid email address");
    return;
  }
  if (!isPasswordStrong(password)) {
    showStatus("Password does not meet all requirements");
    showFieldError("password", "Password does not meet all requirements");
    return;
  }
  if (password !== confirm) {
    showStatus("Passwords do not match");
    showFieldError("confirm-password", "Passwords do not match");
    return;
  }

  const body = { username, email, password };
  if (ageVerified === true) body.age_verified = true;
  if (dob) body.dob = dob;

  setSubmitLoading(true, "register-form", "Creating account…");

  try {
    // CONTRACT: the server middleware requires the access token as an
    // X-API-Access-Token header — a body field is ignored, so register it
    // with the API client (which attaches the header). Capture any
    // previously persisted token first so a failed attempt can restore it.
    const priorAccessToken = window.PlexiAPI._getAccessToken();
    if (accessToken) window.PlexiAPI._setAccessToken(accessToken);

    const result = await window.PlexiAPI.request(
      "POST",
      "/auth/register",
      body,
      false,
    );

    if (result.error) {
      // Restore the prior value rather than wiping the slot unconditionally.
      if (accessToken) window.PlexiAPI._setAccessToken(priorAccessToken);
      const message = result.error.message || "Registration failed";
      showStatus(message);
      // A server rejection only wrote to the banner: focus stayed on the
      // re-enabled submit button and no field was identified as the one to
      // fix, unlike every client-side path above (WCAG 3.3.1; the
      // reset-password and forgot-password pages now flag their failing
      // fields the same way). The route attributes its errors -- its only
      // 409 is "Username or email already exists" (deliberately ambiguous,
      // so flag both and focus the first) and its 400s name the offending
      // field (username issues, "Invalid email", weak password) -- so flag
      // that field inline, tied to the same message, and focus it. A 403
      // (registration disabled), a 401 (auto-login after a successful
      // signup), a 500 or anything unattributed stays banner-only rather
      // than marking a field that may be correct.
      if (result.error.code === 409 || /already exists/i.test(message)) {
        showFieldError("username", message, { focus: false });
        showFieldError("email", message, { focus: false });
        document.getElementById("username")?.focus();
      } else if (result.error.code === 400) {
        if (/username/i.test(message)) {
          showFieldError("username", message);
        } else if (/email/i.test(message)) {
          showFieldError("email", message);
        } else if (/weak|password/i.test(message)) {
          showFieldError("password", message);
        }
      }
      return;
    }

    // Store the bearer SESSION token and redirect to app. The session token
    // must NOT go into the X-API-Access-Token slot (the server validates that
    // header against API access tokens only); the user-entered access token
    // stays registered there for subsequent authenticated calls.
    if (result.token) {
      window.PlexiAPI.token = result.token;
    }
    window.location.href = "/app.html";
  } catch (err) {
    showStatus("Network error: " + (err.message || err));
  } finally {
    setSubmitLoading(false, "register-form", "Create Account");
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────
function showStatus(message) {
  const el = document.getElementById("error-message");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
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

window.PlexiRegister = {
  initRegisterPage,
  handleRegisterSubmit,
  isValidServerAddress,
  normalizeServerAddress,
};
