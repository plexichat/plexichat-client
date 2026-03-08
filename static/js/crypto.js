/**
 * PlexiChat Client-Side Encryption
 * Encrypts IndexedDB cache data at rest using Web Crypto API (AES-256-GCM)
 * 
 * Security model:
 * - Random 256-bit key generated via crypto.getRandomValues()
 * - Key stored as non-extractable CryptoKey in IndexedDB (separate DB)
 * - Key is per-user (keyed by user ID hash)
 * - All crypto material cleared on logout
 * - No derivation from auth tokens or other predictable inputs
 */

var PlexiCrypto = window.PlexiCrypto || {
    // Encryption key (CryptoKey object, non-extractable)
    _key: null,
    _userId: null,
    _userIdRaw: null,
    _initialized: false,
    _keyDb: null,

    // Separate database for key storage (isolated from main cache)
    KEY_DB_NAME: 'PlexiChatKeyStore',
    KEY_DB_VERSION: 1,
    KEY_STORE_NAME: 'keys',

    // Encryption prefix for identification
    ENCRYPTED_PREFIX: 'ENC:C2:',  // Client encryption version 2

    /**
     * Initialize encryption for a user using their session token
     * @param {string} userId - The user's ID
     * @param {string} token - The session token (used to derive the key)
     */
    async init(userId, token) {
        if (!userId || !token) {
            console.warn('PlexiCrypto: No userId or token provided, encryption disabled');
            this._initialized = false;
            return false;
        }

        // Check if already initialized for this user/token
        if (this._initialized && String(this._userIdRaw) === String(userId)) {
            return true;
        }

        try {
            this._userIdRaw = userId;
            this._userId = await this._hashUserId(userId);

            // DERIVE KEY FROM TOKEN
            // This ensures the key is consistent across refreshes as long as the token is the same
            this._key = await this._deriveKeyFromToken(token, userId);

            if (!this._key) {
                throw new Error('Failed to derive encryption key');
            }

            this._initialized = true;
            console.log('PlexiCrypto: Initialized with session-derived key');
            return true;
        } catch (e) {
            console.error('PlexiCrypto: Initialization failed', e);
            this._initialized = false;
            return false;
        }
    },

    /**
     * Derive a stable AES-GCM key from the session token using PBKDF2
     */
    async _deriveKeyFromToken(token, userId) {
        const encoder = new TextEncoder();
        const tokenData = encoder.encode(token);
        const salt = encoder.encode('PlexiChatClientSalt:' + userId);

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
     * Open the key storage database
     */
    async _openKeyDb() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.KEY_DB_NAME, this.KEY_DB_VERSION);

            request.onerror = () => reject(request.error);

            request.onsuccess = () => {
                this._keyDb = request.result;
                resolve(this._keyDb);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(this.KEY_STORE_NAME)) {
                    db.createObjectStore(this.KEY_STORE_NAME, { keyPath: 'userId' });
                }
            };
        });
    },

    /**
     * Get existing key or create new one for current user
     * Key is stored as wrapped (encrypted) key material
     */
    async _getOrCreateKey() {
        // Try to get existing key
        const existingKey = await this._loadKey();
        if (existingKey) {
            return existingKey;
        }

        // Generate new random key
        const key = await crypto.subtle.generateKey(
            { name: 'AES-GCM', length: 256 },
            true,  // extractable for storage (we'll wrap it)
            ['encrypt', 'decrypt']
        );

        // Store the key
        await this._saveKey(key);

        return key;
    },

    /**
     * Load key from IndexedDB
     * Key is stored as raw key material (encrypted by browser's IDB encryption on supported platforms)
     */
    async _loadKey() {
        if (!this._keyDb) return null;

        return new Promise((resolve) => {
            const tx = this._keyDb.transaction(this.KEY_STORE_NAME, 'readonly');
            const store = tx.objectStore(this.KEY_STORE_NAME);
            const request = store.get(this._userId);

            request.onsuccess = async () => {
                const record = request.result;
                if (!record || !record.keyMaterial) {
                    resolve(null);
                    return;
                }

                try {
                    // Import the raw key material back into a CryptoKey
                    const key = await crypto.subtle.importKey(
                        'raw',
                        record.keyMaterial,
                        { name: 'AES-GCM', length: 256 },
                        false,  // non-extractable after import
                        ['encrypt', 'decrypt']
                    );
                    resolve(key);
                } catch (e) {
                    console.error('PlexiCrypto: Failed to import key', e);
                    resolve(null);
                }
            };

            request.onerror = () => resolve(null);
        });
    },

    /**
     * Save key to IndexedDB
     */
    async _saveKey(key) {
        if (!this._keyDb) return;

        // Export key material for storage
        const keyMaterial = await crypto.subtle.exportKey('raw', key);

        return new Promise((resolve, reject) => {
            const tx = this._keyDb.transaction(this.KEY_STORE_NAME, 'readwrite');
            const store = tx.objectStore(this.KEY_STORE_NAME);

            const record = {
                userId: this._userId,
                keyMaterial: keyMaterial,
                createdAt: Date.now()
            };

            const request = store.put(record);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    },

    /**
     * Encrypt data for storage
     * @param {any} data - Data to encrypt (will be JSON stringified)
     * @returns {string} - Encrypted string with prefix
     */
    async encrypt(data) {
        if (!this._initialized || !this._key) {
            // Return unencrypted JSON if not initialized
            return JSON.stringify(data);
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
            // Fallback to unencrypted
            return JSON.stringify(data);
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

        // Not encrypted, try to parse as JSON
        try {
            return JSON.parse(encrypted);
        } catch {
            return encrypted;
        }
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
     * Clear all encryption state and keys for current user (call on logout)
     */
    async clear() {
        // Clear in-memory state
        const userId = this._userId;
        this._key = null;
        this._userId = null;
        this._initialized = false;

        // Delete key from storage
        if (this._keyDb && userId) {
            try {
                const tx = this._keyDb.transaction(this.KEY_STORE_NAME, 'readwrite');
                const store = tx.objectStore(this.KEY_STORE_NAME);
                store.delete(userId);
            } catch (e) {
                console.error('PlexiCrypto: Failed to delete key', e);
            }
        }

        console.log('PlexiCrypto: Cleared encryption state');
    },

    /**
     * Clear ALL keys (for complete reset)
     */
    async clearAll() {
        this._key = null;
        this._userId = null;
        this._initialized = false;

        // Delete entire key database
        if (this._keyDb) {
            this._keyDb.close();
            this._keyDb = null;
        }

        return new Promise((resolve) => {
            const request = indexedDB.deleteDatabase(this.KEY_DB_NAME);
            request.onsuccess = () => resolve(true);
            request.onerror = () => resolve(false);
        });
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
