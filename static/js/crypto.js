/**
 * PlexiChat Client-Side Encryption
 * Encrypts IndexedDB cache data at rest using Web Crypto API (AES-256-GCM)
 */

const PlexiCrypto = {
    // Encryption key (derived from user token + salt)
    _key: null,
    _salt: null,
    _initialized: false,
    
    // Storage keys
    SALT_KEY: 'plexichat_crypto_salt',
    KEY_HASH_KEY: 'plexichat_crypto_key_hash',
    
    // Encryption prefix for identification
    ENCRYPTED_PREFIX: 'ENC:C1:',  // Client encryption version 1
    
    /**
     * Initialize encryption with user's auth token
     * @param {string} userToken - The user's authentication token
     */
    async init(userToken) {
        if (!userToken) {
            console.warn('PlexiCrypto: No token provided, encryption disabled');
            this._initialized = false;
            return false;
        }
        
        try {
            // Get or generate salt
            this._salt = this._getSalt();
            
            // Derive key from token + salt using PBKDF2
            this._key = await this._deriveKey(userToken, this._salt);
            this._initialized = true;
            
            // Store hash of key for validation on reload
            const keyHash = await this._hashKey(this._key);
            localStorage.setItem(this.KEY_HASH_KEY, keyHash);
            
            console.log('PlexiCrypto: Initialized successfully');
            return true;
        } catch (e) {
            console.error('PlexiCrypto: Initialization failed', e);
            this._initialized = false;
            return false;
        }
    },
    
    /**
     * Get or generate encryption salt
     */
    _getSalt() {
        let saltB64 = localStorage.getItem(this.SALT_KEY);
        if (saltB64) {
            return this._base64ToBytes(saltB64);
        }
        
        // Generate new 16-byte salt
        const salt = crypto.getRandomValues(new Uint8Array(16));
        localStorage.setItem(this.SALT_KEY, this._bytesToBase64(salt));
        return salt;
    },
    
    /**
     * Derive encryption key from token using PBKDF2
     */
    async _deriveKey(token, salt) {
        const encoder = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            encoder.encode(token),
            'PBKDF2',
            false,
            ['deriveKey']
        );
        
        return crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: salt,
                iterations: 50000,  // Lower than server for client performance
                hash: 'SHA-256'
            },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    },
    
    /**
     * Hash the key for validation
     */
    async _hashKey(key) {
        const exported = await crypto.subtle.exportKey('raw', key);
        const hashBuffer = await crypto.subtle.digest('SHA-256', exported);
        return this._bytesToBase64(new Uint8Array(hashBuffer));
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
            
            // Generate random 12-byte IV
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
        
        // Check if it's encrypted
        if (!encrypted.startsWith(this.ENCRYPTED_PREFIX)) {
            // Not encrypted, try to parse as JSON
            try {
                return JSON.parse(encrypted);
            } catch {
                return encrypted;
            }
        }
        
        if (!this._initialized || !this._key) {
            console.warn('PlexiCrypto: Cannot decrypt, not initialized');
            return null;
        }
        
        try {
            const data = encrypted.slice(this.ENCRYPTED_PREFIX.length);
            const combined = this._base64ToBytes(data);
            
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
        return typeof data === 'string' && data.startsWith(this.ENCRYPTED_PREFIX);
    },
    
    /**
     * Check if encryption is available and initialized
     */
    isReady() {
        return this._initialized && this._key !== null;
    },
    
    /**
     * Clear encryption state (on logout)
     */
    clear() {
        this._key = null;
        this._salt = null;
        this._initialized = false;
        // Don't clear salt - it can be reused
        localStorage.removeItem(this.KEY_HASH_KEY);
    },
    
    // Utility functions
    _bytesToBase64(bytes) {
        return btoa(String.fromCharCode(...bytes));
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
