# Security settings

Manage two-factor authentication (TOTP) and passkeys (WebAuthn).

## Overview

The security module lets you enable, confirm, and disable TOTP-based 2FA and register, rename, and revoke WebAuthn passkeys. 2FA calls go to `PlexiAPI` methods in `plexichat-client/src/js/api/twofa.js:13` and passkey calls go to `plexichat-client/src/js/api/passkeys.js:25`. The module does not handle OAuth, bulk settings, or webhooks.

Related code: `plexichat-client/src/js/settings/security/index.js:16`, `plexichat-client/src/js/settings/security/twofa.js:17`, `plexichat-client/src/js/settings/security/passkeys.js:17`.

## Files

| File | Description |
|------|-------------|
| `index.js` | Initializes the security section and binds passkey listeners. |
| `twofa.js` | TOTP enable, confirm, and disable flows. |
| `passkeys.js` | WebAuthn registration, listing, renaming, and revocation. |

## Before you begin

* You must be authenticated.
* For passkeys, the browser must expose `window.PublicKeyCredential`. The module checks this before enabling the Add Passkey button. See `passkeys.js:22` and `index.js:34`.

## Exports

### `index.js`

| Export | Description |
|--------|-------------|
| `initSecurity()` | Sets up 2FA and passkey listeners and loads the current 2FA status. Call this when the security tab mounts. See `index.js:16`. |
| `setupPasskeyListeners()` | Binds the Add Passkey button, cancel button, and form submit. Also loads passkeys when the `#security` hash is active. See `index.js:28`. |

Re-exports for backward compatibility:

* From `passkeys.js`: `loadPasskeys`, `showAddPasskeyModal`, `hideAddPasskeyModal`, `handleAddPasskey`, `revokePasskey`, `renamePasskey`.
* From `twofa.js`: `load2FAStatus`, `setup2FAListeners`, `startEnable2FA`, `doEnable2FA`, `handleDisable2FA`, `handleConfirm2FA`, `handleCancel2FA`, `showDisable2FA`, `cancelDisable2FA`.

### `twofa.js`

| Export | Description |
|--------|-------------|
| `load2FAStatus()` | Calls `PlexiAPI.get2FAStatus()` (`GET /auth/2fa/status`) and updates `#2fa-status` and `#setup-2fa-btn`. Considers both `result.enabled` and `currentUser.totp_enabled`. See `twofa.js:17`. |
| `startEnable2FA()` | Opens the password gate via `showEditModal('2fa-password')`. See `twofa.js:64`. |
| `doEnable2FA(password)` | Calls `PlexiAPI.enable2FA(password)` (`POST /auth/2fa/enable`) and renders the QR code, secret, and backup codes. See `twofa.js:76`. |
| `showDisable2FA()` | Shows `#2fa-disable-container` and hides `#2fa-actions`. See `twofa.js:121`. |
| `cancelDisable2FA()` | Hides the disable form, clears its inputs, and restores the actions view. See `twofa.js:132`. |
| `handleDisable2FA(e)` | Submits the disable form. Requires `password` and `code`, calls `PlexiAPI.disable2FA(password, code)` (`POST /auth/2fa/disable`), and reloads the status on success. See `twofa.js:147`. |
| `handleConfirm2FA(e)` | Confirms setup. Requires a 6-digit `code`, calls `PlexiAPI.confirm2FA(code)` (`POST /auth/2fa/confirm`), and reloads the status on success. See `twofa.js:191`. |
| `handleCancel2FA()` | Cancels setup and resets the confirm form. See `twofa.js:227`. |
| `setup2FAListeners()` | Binds submit and click listeners for the confirm and disable forms. See `twofa.js:240`. |

### `passkeys.js`

| Export | Description |
|--------|-------------|
| `loadPasskeys()` | Calls `PlexiAPI.listPasskeys()` (`GET /auth/passkeys`) and renders `#passkey-list`. Binds rename and revoke buttons per passkey. See `passkeys.js:17`. |
| `showAddPasskeyModal()` | Shows `#add-passkey-modal` and focuses the device name input. See `passkeys.js:79`. |
| `hideAddPasskeyModal()` | Hides `#add-passkey-modal`. See `passkeys.js:95`. |
| `handleAddPasskey(e)` | Full WebAuthn create flow: gets options via `POST /auth/passkeys/options/register`, converts `challenge`, `user.id`, and `excludeCredentials[].id` from base64url, calls `navigator.credentials.create()`, converts the credential back to base64url, and completes with `POST /auth/passkeys/register`. See `passkeys.js:107`. |
| `revokePasskey(passkeyId)` | Confirms, then calls `DELETE /auth/passkeys/{passkeyId}` and reloads the list. See `passkeys.js:188`. |
| `renamePasskey(passkeyId)` | Prompts for a new name, then calls `PATCH /auth/passkeys/{passkeyId}` with `{ name }` and reloads the list. See `passkeys.js:213`. |
| `base64urlToBuffer(base64url)` | Converts a base64url string to an `ArrayBuffer` for WebAuthn. |
| `bufferToBase64url(buffer)` | Converts an `ArrayBuffer` to a base64url string for the server. |
| `currentPasskeys`, `setCurrentPasskeys` | State accessors re-exported from `plexichat-client/src/js/settings/state.js`. |

## API endpoints

| Method | Path | Used by |
|--------|------|---------|
| `GET` | `/auth/2fa/status` | `load2FAStatus`. See `plexichat-client/src/js/api/twofa.js:40`. |
| `POST` | `/auth/2fa/enable` | `enable2FA`. Body: `{ password }`. See `plexichat-client/src/js/api/twofa.js:13`. |
| `POST` | `/auth/2fa/confirm` | `confirm2FA`. Body: `{ code }`. See `plexichat-client/src/js/api/twofa.js:22`. |
| `POST` | `/auth/2fa/disable` | `disable2FA`. Body: `{ password, code }`. See `plexichat-client/src/js/api/twofa.js:32`. |
| `GET` | `/auth/passkeys` | `listPasskeys`. See `plexichat-client/src/js/api/passkeys.js:72`. |
| `POST` | `/auth/passkeys/options/register` | `getPasskeyRegisterOptions`. Body: `{ device_name }`. See `plexichat-client/src/js/api/passkeys.js:25`. |
| `POST` | `/auth/passkeys/register` | `registerPasskey`. Body: `{ challenge_id, credential }`. See `plexichat-client/src/js/api/passkeys.js:37`. |
| `DELETE` | `/auth/passkeys/{passkeyId}` | `revokePasskey`. See `plexichat-client/src/js/api/passkeys.js:81`. |
| `PATCH` | `/auth/passkeys/{passkeyId}` | `renamePasskey`. Body: `{ name }`. See `plexichat-client/src/js/api/passkeys.js:91`. |

## Procedures

### Enable 2FA

1. Call `startEnable2FA()` or click the Enable button to open the password modal.
2. Enter your password. The modal calls `doEnable2FA(password)`.
3. Scan the QR code at `#2fa-qr-code` or copy the secret from `#2fa-secret`. Save the backup codes from `#backup-codes-list`.
4. Enter the 6-digit code from your authenticator app in `#2fa-confirm-code` and submit. `handleConfirm2FA()` calls `POST /auth/2fa/confirm`.
5. On success, the module shows a toast and calls `load2FAStatus()` to refresh the UI.

### Disable 2FA

1. Click Disable to show `#2fa-disable-container`.
2. Enter your password and a current TOTP code.
3. Submit. `handleDisable2FA()` calls `POST /auth/2fa/disable`.
4. On success, the module clears the form and reloads the status.

### Add a passkey

1. Click Add Passkey to open `#add-passkey-modal`.
2. Enter a device name and submit. `handleAddPasskey()` fetches registration options, triggers the browser WebAuthn prompt, and completes registration.
3. On success, the modal closes and `loadPasskeys()` refreshes the list.

## Error handling

* 2FA errors use `result.error.code`: `401` indicates an invalid password or code, `409` indicates 2FA is already enabled, `400` indicates an invalid code format.
* Passkey registration shows specific messages for `NotAllowedError` (cancelled or timed out) and `SecurityError` (requires HTTPS or localhost). Other errors display `err.message`.
