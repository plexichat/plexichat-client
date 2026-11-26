/**
 * Plexichat Client-Side Encryption
 * Encrypts IndexedDB cache data at rest using Web Crypto API (AES-256-GCM)
 * 
 * Security model:
 * - Session-derived key: a stable AES-256-GCM key is derived from the user's
 *   session token with PBKDF2 (SHA-256, 100k iterations, per-user salt), so
 *   the key survives page refreshes for the same session and is never
 *   persisted anywhere.
 * - The key is held in memory only as a non-extractable CryptoKey; nothing is
 *   stored that could decrypt the cache without the session token.
 * - All crypto state is cleared on logout (clear()/clearAll()).
 * - Fail-closed: init() without a userId + session token refuses to claim a
 *   ready state (logged once per degraded phase), and encrypt() throws while
 *   uninitialized so a plaintext fallback can never silently replace an
 *   encrypted write.
 */

var PlexiCrypto = window.PlexiCrypto || {
    // Encryption key (CryptoKey object, non-extractable)
    _key: null,
    _userId: null,
    _userIdRaw: null,
    _initialized: false,
    // One-shot diagnostic flags so a degraded (token-less) session explains
    // itself loudly once instead of spamming the console on every retry.
    // Both are re-armed when init() runs with credentials (even if the
    // attempt fails) or when state is cleared.
    _warnedMissingCredentials: false,
    _warnedRefusal: false,

    _tokenHash: null,
    // Encryption prefix for identification
    ENCRYPTED_PREFIX: 'ENC:C2:',  // Client encryption version 2

    // PBKDF2 derivation is deliberately slow. An init() (or a logout's
    // clear()) that starts while another derivation is in flight can resume
    // afterwards and overwrite the newer key/identity with stale material.
    // That leaves freshly written cache rows encrypted under a previous
    // user's key: a cross-user leak plus silent data loss on the next login.
    // Every init bumps the generation and clear() bumps it too, so a pending
    // derivation can neither win a race nor revive a logged-out session.
    _initGeneration: 0,
    // Serialize derivations so "the identity requested last wins"
    // deterministically, instead of "whichever PBKDF2 happens to finish last".
    _initChain: Promise.resolve(),

    /**
     * Initialize encryption for a user using their session token
     * @param {string} userId - The user's ID
     * @param {string} token - The session token (used to derive the key)
     */
    async init(userId, token) {
        const generation = ++this._initGeneration;
        const previous = this._initChain;
        let release;
        this._initChain = new Promise((resolve) => { release = resolve; });
        await previous;
        try {
            if (generation !== this._initGeneration) return false;
            return await this._initDerived(userId, token, generation);
        } finally {
            release();
        }
    },

    async _initDerived(userId, token, generation) {
        if (!userId || !token) {
            // Fail loud ONCE per degraded phase, never silently "disabled":
            // callers must pass the session token so cache-at-rest encryption
            // is always active. A missing token is a programming error or a
            // token-less (storage-blocked) session; either way the module
            // refuses to claim a ready state. Later retries stay silent so a
            // degraded session does not spam the console on every cache
            // write, while any later credentialed init re-arms the warning.
            if (!this._warnedMissingCredentials) {
                this._warnedMissingCredentials = true;
                console.error(
                    'PlexiCrypto: init requires a userId and session token; ' +
                    'cache-at-rest encryption is NOT active.'
                );
            }
            this._key = null;
            this._initialized = false;
            return false;
        }

        // Check if already initialized for this user/token - must also match token
        const incomingTokenHash = await this._hashToken(token);
        if (generation !== this._initGeneration) return false;
        if (this._initialized && String(this._userIdRaw) === String(userId) && this._tokenHash === incomingTokenHash) {
            return true;
        }
        // Token rotated for same user: re-derive required; fall through
        if (this._initialized && String(this._userIdRaw) === String(userId) && this._tokenHash !== incomingTokenHash) {
            console.log('PlexiCrypto: token rotated, re-deriving key for', userId);
        }

        // A fresh credentialed attempt is a new condition: re-arm the
        // missing-credentials warning so a later no-credentials call reports
        // again even if this attempt fails (the flag would otherwise stay set
        // forever after one failed credentialed init).
        this._warnedMissingCredentials = false;

        try {
            const hashedUserId = await this._hashUserId(userId);
            if (generation !== this._initGeneration) return false;

            // DERIVE KEY FROM TOKEN
            // This ensures the key is consistent across refreshes as long as the token is the same
            const derivedKey = await this._deriveKeyFromToken(token, userId);
            if (generation !== this._initGeneration) return false;
            if (!derivedKey) {
                throw new Error('Failed to derive encryption key');
            }

            // Commit every field atomically, and only after this request is
            // still current. A logout/clear() during derivation must not be
            // undone by a stale init reinstalling its key.
            this._userIdRaw = userId;
            this._tokenHash = incomingTokenHash;
            this._userId = hashedUserId;
            this._key = derivedKey;
            this._initialized = true;
            // Re-arm the refusal diagnostic: a successful init means a later
            // degradation is a new, reportable condition.
            this._warnedRefusal = false;
            console.log('PlexiCrypto: Initialized with session-derived key');
            return true;
        } catch (e) {
            console.error('PlexiCrypto: Initialization failed', e);
            if (generation === this._initGeneration) this._initialized = false;
            return false;
        }
    },

    /**
     * Derive a stable AES-GCM key from the session token using PBKDF2
     */
    async _deriveKeyFromToken(token, userId) {
        const encoder = new TextEncoder();
        const tokenData = encoder.encode(token);
        const salt = encoder.encode('PlexichatClientSalt:' + userId);

        // 1. Create a base key from the token
        const baseKey = await crypto.subtle.importKey(
            'raw',
            tokenData,
            'PBKDF2',
            false,
            ['deriveKey']
        );

        // 2. Derive the actual AES-GCM key
        return await crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: salt,
                iterations: 100000,
                hash: 'SHA-256'
            },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false, // non-extractable for security
            ['encrypt', 'decrypt']
        );
    },

    /**
     * Hash userId for key isolation (SHA-256)
     */
    async _hashUserId(userId) {
        const encoder = new TextEncoder();
        const data = encoder.encode(String(userId));
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    },

    /**
     * Encrypt data for storage
     * @param {any} data - Data to encrypt (will be JSON stringified)
     * @returns {string} - Encrypted string with prefix
     */
    async encrypt(data) {
        if (!this._initialized || !this._key) {
            // Never emit plaintext from the encryption API. Callers that
            // cannot establish a session-derived key must fail closed
            // (cacheMessages skips the write) instead of storing plaintext.
            throw new Error(
                'PlexiCrypto: not initialized; refusing to emit plaintext'
            );
        }

        try {
            const encoder = new TextEncoder();
            const plaintext = encoder.encode(JSON.stringify(data));

            // Generate random 12-byte IV (NIST recommended for GCM)
            const iv = crypto.getRandomValues(new Uint8Array(12));

            // Encrypt
            const ciphertext = await crypto.subtle.encrypt(
                { name: 'AES-GCM', iv: iv },
                this._key,
                plaintext
            );

            // Combine IV + ciphertext
            const combined = new Uint8Array(iv.length + ciphertext.byteLength);
            combined.set(iv);
            combined.set(new Uint8Array(ciphertext), iv.length);

            return this.ENCRYPTED_PREFIX + this._bytesToBase64(combined);
        } catch (e) {
            console.error('PlexiCrypto: Encryption failed', e);
            // Rethrow: a failed encryption must never degrade to plaintext.
            throw e;
        }
    },

    /**
     * Decrypt data from storage
     * @param {string} encrypted - Encrypted string (or plain JSON)
     * @returns {any} - Decrypted data
     */
    async decrypt(encrypted) {
        if (!encrypted) return null;

        // Check for v2 encryption prefix
        if (encrypted.startsWith(this.ENCRYPTED_PREFIX)) {
            return this._decryptV2(encrypted);
        }

        // Check for v1 encryption prefix (legacy)
        if (encrypted.startsWith('ENC:C1:')) {
            // V1 data cannot be decrypted with new key - return null
            // This will cause cache miss and fresh fetch from server
            console.warn('PlexiCrypto: Legacy v1 encrypted data found, cannot decrypt');
            return null;
        }

        // No plaintext fallback. A value that is not a v2 ciphertext cannot be
        // authenticated with the session key, and returning its parsed JSON
        // would silently turn a failed decryption into trusted cache content.
        // Callers that see null treat the entry as a cache miss and refetch.
        return null;
    },

    /**
     * Decrypt v2 format data
     */
    async _decryptV2(encrypted) {
        if (!this._initialized || !this._key) {
            console.warn('PlexiCrypto: Cannot decrypt, not initialized');
            return null;
        }

        try {
            const data = encrypted.slice(this.ENCRYPTED_PREFIX.length);
            const combined = this._base64ToBytes(data);

            if (combined.length < 28) {  // 12 (IV) + 16 (min ciphertext with tag)
                throw new Error('Data too short');
            }

            // Extract IV and ciphertext
            const iv = combined.slice(0, 12);
            const ciphertext = combined.slice(12);

            // Decrypt
            const plaintext = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: iv },
                this._key,
                ciphertext
            );

            const decoder = new TextDecoder();
            return JSON.parse(decoder.decode(plaintext));
        } catch (e) {
            console.error('PlexiCrypto: Decryption failed', e);
            return null;
        }
    },

    /**
     * Check if data is encrypted
     */
    isEncrypted(data) {
        if (typeof data !== 'string') return false;
        return data.startsWith(this.ENCRYPTED_PREFIX) || data.startsWith('ENC:C1:');
    },

    /**
     * Check if encryption is available and initialized
     */
    isReady() {
        return this._initialized && this._key !== null;
    },

    /**
     * Whether init() already logged a missing-credentials failure during the
     * current degraded phase. state.js uses this to avoid repeating the root
     * cause when it refuses a cache write (single consolidated signal).
     */
    missingCredentialsLogged() {
        return this._warnedMissingCredentials;
    },

    /**
     * One-shot refusal warning. Returns true only for the first call per
     * degraded phase, so repeat cache batches stay silent; re-armed by a
     * successful init() or clear()/clearAll().
     */
    noteRefusalWarning() {
        const first = !this._warnedRefusal;
        this._warnedRefusal = true;
        return first;
    },

    /**
     * Clear all encryption state and keys for current user (call on logout)
     */
    async clear() {
        // Invalidate any derivation still in flight so it cannot reinstall a
        // key after logout/account switch.
        this._initGeneration += 1;
        // Clear in-memory state. The session-derived key lives in memory only,
        // so there is no on-disk key store to purge.
        this._key = null;
        this._userId = null;
        this._userIdRaw = null;
        this._tokenHash = null;
        this._initialized = false;
        this._warnedMissingCredentials = false;
        this._warnedRefusal = false;

        console.log('PlexiCrypto: Cleared encryption state');
    },

    /**
     * Clear ALL keys (for complete reset)
     */
    async clearAll() {
        // With the session-derived key model there is no separate key
        // database, so this is the same reset as clear() (kept for API
        // compatibility with older callers).
        this._initGeneration += 1;
        this._key = null;
        this._userId = null;
        this._userIdRaw = null;
        this._tokenHash = null;
        this._initialized = false;
        this._warnedMissingCredentials = false;
        this._warnedRefusal = false;
        return true;
    },

    async _hashToken(token) {
        const encoder = new TextEncoder();
        const data = encoder.encode(String(token));
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    },

    // Utility functions
    _bytesToBase64(bytes) {
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    },

    _base64ToBytes(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }
};

// Export for use in other modules
window.PlexiCrypto = PlexiCrypto;
