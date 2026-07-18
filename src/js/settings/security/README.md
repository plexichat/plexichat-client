# Settings Security Module

Security settings including 2FA (TOTP) and passkey (WebAuthn) management.

## Files

- **index.js** - Main entry point, binds event listeners
- **twofa.js** - 2FA (TOTP) functions
- **passkeys.js** - Passkey (WebAuthn) management

## Exports

### index.js
- `initSecurity()` - Initialize security section
- `setup2FAListeners()` - Bind 2FA event listeners
- `setupPasskeyListeners()` - Bind passkey event listeners
- `load2FAStatus()` - Load 2FA status from server
- `loadPasskeys()` - Load registered passkeys
- `startEnable2FA()` - Start 2FA enable flow
- `doEnable2FA(password)` - Complete 2FA enable
- `showDisable2FA()` - Show disable 2FA form
- `cancelDisable2FA()` - Cancel disable 2FA

### twofa.js
- `load2FAStatus()` - Load 2FA status
- `startEnable2FA()` - Start 2FA enable (shows password modal)
- `doEnable2FA(password)` - Enable 2FA with password
- `showDisable2FA()` - Show disable form
- `cancelDisable2FA()` - Cancel disable
- `handleDisable2FA(e)` - Handle disable form submit
- `handleConfirm2FA(e)` - Handle TOTP confirmation
- `handleCancel2FA()` - Handle cancel setup
- `setup2FAListeners()` - Bind 2FA event listeners

### passkeys.js
- `loadPasskeys()` - Load passkeys from server
- `showAddPasskeyModal()` - Show add passkey modal
- `hideAddPasskeyModal()` - Hide add passkey modal
- `handleAddPasskey(e)` - Handle add passkey form
- `revokePasskey(passkeyId)` - Revoke a passkey
- `renamePasskey(passkeyId)` - Rename a passkey
- `base64urlToBuffer(base64url)` - Convert base64url to ArrayBuffer
- `bufferToBase64url(buffer)` - Convert ArrayBuffer to base64url
- `currentPasskeys` - Current passkeys array (state)
- `setCurrentPasskeys(passkeys)` - Set current passkeys (state)