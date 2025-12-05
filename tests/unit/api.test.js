/**
 * Unit tests for PlexiAPI client
 */

// Mock PlexiAPI module
const PlexiAPI = {
    baseUrl: null,
    token: null,
    serverVersion: null,
    clientVersion: null,
    isCompatible: true,
    updateRequired: false,
    _cache: new Map(),
    _cacheTTL: {
        '/users/@me': 60000,
        '/servers': 30000,
        '/relationships/@me': 30000,
        'default': 15000
    },
    _rateLimits: new Map(),

    init(apiUrl, token) {
        let base = apiUrl.replace(/\/$/, '');
        if (!base.endsWith('/api/v1')) {
            base = base + '/api/v1';
        }
        this.baseUrl = base;
        this.token = token;
        this.clientVersion = 'a.1.0-1';
    },

    _getCacheTTL(endpoint) {
        return this._cacheTTL[endpoint] || this._cacheTTL['default'];
    },

    _getCached(key) {
        const cached = this._cache.get(key);
        if (cached && Date.now() < cached.expires) {
            return cached.data;
        }
        this._cache.delete(key);
        return null;
    },

    _setCache(key, data, ttl) {
        this._cache.set(key, { data, expires: Date.now() + ttl });
    },

    invalidateCache(pattern = null) {
        if (pattern) {
            for (const key of this._cache.keys()) {
                if (key.includes(pattern)) {
                    this._cache.delete(key);
                }
            }
        } else {
            this._cache.clear();
        }
    },

    async request(method, endpoint, data = null, useCache = true) {
        const cacheKey = `${method}:${endpoint}`;
        if (method === 'GET' && useCache) {
            const cached = this._getCached(cacheKey);
            if (cached) return cached;
        }

        const headers = { 
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        };
        
        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }

        const options = { method, headers };
        if (data) options.body = JSON.stringify(data);
        
        try {
            const response = await fetch(this.baseUrl + endpoint, options);
            
            if (response.status === 204) {
                return { success: true };
            }
            
            const result = await response.json();
            
            if (method === 'GET' && !result.error) {
                this._setCache(cacheKey, result, this._getCacheTTL(endpoint));
            }
            
            return result;
        } catch (error) {
            return { error: { code: 0, message: error.message } };
        }
    }
};

describe('PlexiAPI', () => {
    beforeEach(() => {
        PlexiAPI.baseUrl = null;
        PlexiAPI.token = null;
        PlexiAPI._cache.clear();
        PlexiAPI._rateLimits.clear();
    });

    describe('init', () => {
        test('should set baseUrl with /api/v1 suffix', () => {
            PlexiAPI.init('http://localhost:8000', 'test-token');
            expect(PlexiAPI.baseUrl).toBe('http://localhost:8000/api/v1');
        });

        test('should not duplicate /api/v1 suffix', () => {
            PlexiAPI.init('http://localhost:8000/api/v1', 'test-token');
            expect(PlexiAPI.baseUrl).toBe('http://localhost:8000/api/v1');
        });

        test('should remove trailing slash', () => {
            PlexiAPI.init('http://localhost:8000/', 'test-token');
            expect(PlexiAPI.baseUrl).toBe('http://localhost:8000/api/v1');
        });

        test('should set token', () => {
            PlexiAPI.init('http://localhost:8000', 'my-auth-token');
            expect(PlexiAPI.token).toBe('my-auth-token');
        });

        test('should set client version', () => {
            PlexiAPI.init('http://localhost:8000', 'token');
            expect(PlexiAPI.clientVersion).toBe('a.1.0-1');
        });
    });

    describe('caching', () => {
        test('should return correct TTL for known endpoints', () => {
            expect(PlexiAPI._getCacheTTL('/users/@me')).toBe(60000);
            expect(PlexiAPI._getCacheTTL('/servers')).toBe(30000);
            expect(PlexiAPI._getCacheTTL('/relationships/@me')).toBe(30000);
        });

        test('should return default TTL for unknown endpoints', () => {
            expect(PlexiAPI._getCacheTTL('/unknown')).toBe(15000);
        });

        test('should cache and retrieve data', () => {
            PlexiAPI._setCache('test-key', { data: 'test' }, 60000);
            expect(PlexiAPI._getCached('test-key')).toEqual({ data: 'test' });
        });

        test('should return null for expired cache', () => {
            PlexiAPI._setCache('expired-key', { data: 'old' }, -1000);
            expect(PlexiAPI._getCached('expired-key')).toBeNull();
        });

        test('should invalidate all cache', () => {
            PlexiAPI._setCache('key1', { data: 1 }, 60000);
            PlexiAPI._setCache('key2', { data: 2 }, 60000);
            PlexiAPI.invalidateCache();
            expect(PlexiAPI._cache.size).toBe(0);
        });

        test('should invalidate cache by pattern', () => {
            PlexiAPI._setCache('GET:/servers', { data: 1 }, 60000);
            PlexiAPI._setCache('GET:/users/@me', { data: 2 }, 60000);
            PlexiAPI.invalidateCache('/servers');
            expect(PlexiAPI._getCached('GET:/servers')).toBeNull();
            expect(PlexiAPI._getCached('GET:/users/@me')).toEqual({ data: 2 });
        });
    });

    describe('request', () => {
        beforeEach(() => {
            PlexiAPI.init('http://localhost:8000', 'test-token');
        });

        test('should make GET request with auth header', async () => {
            global.fetch.mockResolvedValueOnce({
                status: 200,
                json: () => Promise.resolve({ id: 1, username: 'test' })
            });

            const result = await PlexiAPI.request('GET', '/users/@me');
            
            expect(global.fetch).toHaveBeenCalledWith(
                'http://localhost:8000/api/v1/users/@me',
                expect.objectContaining({
                    method: 'GET',
                    headers: expect.objectContaining({
                        'Authorization': 'Bearer test-token'
                    })
                })
            );
            expect(result).toEqual({ id: 1, username: 'test' });
        });

        test('should make POST request with body', async () => {
            global.fetch.mockResolvedValueOnce({
                status: 200,
                json: () => Promise.resolve({ success: true })
            });

            await PlexiAPI.request('POST', '/auth/login', { username: 'test', password: 'pass' });
            
            expect(global.fetch).toHaveBeenCalledWith(
                'http://localhost:8000/api/v1/auth/login',
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ username: 'test', password: 'pass' })
                })
            );
        });

        test('should return success for 204 response', async () => {
            global.fetch.mockResolvedValueOnce({
                status: 204
            });

            const result = await PlexiAPI.request('DELETE', '/messages/123');
            expect(result).toEqual({ success: true });
        });

        test('should return error on network failure', async () => {
            global.fetch.mockRejectedValueOnce(new Error('Network error'));

            const result = await PlexiAPI.request('GET', '/users/@me');
            expect(result.error).toBeDefined();
            expect(result.error.message).toBe('Network error');
        });

        test('should use cached response for GET requests', async () => {
            global.fetch.mockResolvedValueOnce({
                status: 200,
                json: () => Promise.resolve({ id: 1 })
            });

            // First request - should fetch
            await PlexiAPI.request('GET', '/users/@me');
            expect(global.fetch).toHaveBeenCalledTimes(1);

            // Second request - should use cache
            const result = await PlexiAPI.request('GET', '/users/@me');
            expect(global.fetch).toHaveBeenCalledTimes(1);
            expect(result).toEqual({ id: 1 });
        });

        test('should skip cache when useCache is false', async () => {
            global.fetch.mockResolvedValue({
                status: 200,
                json: () => Promise.resolve({ id: 1 })
            });

            await PlexiAPI.request('GET', '/users/@me', null, true);
            await PlexiAPI.request('GET', '/users/@me', null, false);
            
            expect(global.fetch).toHaveBeenCalledTimes(2);
        });
    });
});
