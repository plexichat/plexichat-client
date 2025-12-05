/**
 * Unit tests for Telemetry module
 */

// Mock TelemetryManager
const TelemetryManager = {
    enabled: false,
    batchSize: 10,
    flushInterval: 30000,
    queue: [],
    flushTimer: null,
    apiUrl: null,

    init(apiUrl) {
        this.apiUrl = apiUrl;
        this.enabled = localStorage.getItem('plexichat-telemetry-enabled') === 'true';
        if (this.enabled) {
            this.startFlushTimer();
        }
    },

    setEnabled(enabled) {
        this.enabled = enabled;
        localStorage.setItem('plexichat-telemetry-enabled', enabled ? 'true' : 'false');
        if (enabled) {
            this.startFlushTimer();
        } else {
            this.stopFlushTimer();
            this.queue = [];
        }
    },

    isEnabled() {
        return this.enabled;
    },

    record(metric, value, metadata = {}) {
        if (!this.enabled) return;
        
        this.queue.push({
            metric,
            value,
            metadata,
            timestamp: Date.now()
        });

        if (this.queue.length >= this.batchSize) {
            this.flush();
        }
    },

    startFlushTimer() {
        this.stopFlushTimer();
        this.flushTimer = setInterval(() => this.flush(), this.flushInterval);
    },

    stopFlushTimer() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
            this.flushTimer = null;
        }
    },

    async flush() {
        if (this.queue.length === 0 || !this.apiUrl) return;

        const batch = [...this.queue];
        this.queue = [];

        try {
            await fetch(`${this.apiUrl}/telemetry/response-times`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ metrics: batch })
            });
        } catch (err) {
            // Re-queue on failure (up to limit)
            if (this.queue.length < 100) {
                this.queue.push(...batch);
            }
        }
    },

    destroy() {
        this.stopFlushTimer();
        this.queue = [];
    }
};

describe('TelemetryManager', () => {
    beforeEach(() => {
        TelemetryManager.enabled = false;
        TelemetryManager.queue = [];
        TelemetryManager.flushTimer = null;
        TelemetryManager.apiUrl = null;
        localStorage.clear();
        jest.useFakeTimers();
    });

    afterEach(() => {
        TelemetryManager.destroy();
        jest.useRealTimers();
    });

    describe('init', () => {
        test('should set apiUrl', () => {
            TelemetryManager.init('http://localhost:8000/api/v1');
            expect(TelemetryManager.apiUrl).toBe('http://localhost:8000/api/v1');
        });

        test('should read enabled state from localStorage', () => {
            localStorage.setItem('plexichat-telemetry-enabled', 'true');
            TelemetryManager.init('http://localhost:8000/api/v1');
            expect(TelemetryManager.enabled).toBe(true);
        });

        test('should default to disabled', () => {
            TelemetryManager.init('http://localhost:8000/api/v1');
            expect(TelemetryManager.enabled).toBe(false);
        });
    });

    describe('setEnabled', () => {
        test('should enable telemetry and save to localStorage', () => {
            TelemetryManager.setEnabled(true);
            expect(TelemetryManager.enabled).toBe(true);
            expect(localStorage.getItem('plexichat-telemetry-enabled')).toBe('true');
        });

        test('should disable telemetry and clear queue', () => {
            TelemetryManager.enabled = true;
            TelemetryManager.queue = [{ metric: 'test', value: 1 }];
            TelemetryManager.setEnabled(false);
            expect(TelemetryManager.enabled).toBe(false);
            expect(TelemetryManager.queue).toEqual([]);
        });

        test('should start flush timer when enabled', () => {
            TelemetryManager.setEnabled(true);
            expect(TelemetryManager.flushTimer).not.toBeNull();
        });

        test('should stop flush timer when disabled', () => {
            TelemetryManager.setEnabled(true);
            TelemetryManager.setEnabled(false);
            expect(TelemetryManager.flushTimer).toBeNull();
        });
    });

    describe('isEnabled', () => {
        test('should return current enabled state', () => {
            expect(TelemetryManager.isEnabled()).toBe(false);
            TelemetryManager.enabled = true;
            expect(TelemetryManager.isEnabled()).toBe(true);
        });
    });

    describe('record', () => {
        test('should not record when disabled', () => {
            TelemetryManager.enabled = false;
            TelemetryManager.record('page_load', 100);
            expect(TelemetryManager.queue).toEqual([]);
        });

        test('should add metric to queue when enabled', () => {
            TelemetryManager.enabled = true;
            TelemetryManager.record('page_load', 100, { page: 'home' });
            
            expect(TelemetryManager.queue).toHaveLength(1);
            expect(TelemetryManager.queue[0]).toMatchObject({
                metric: 'page_load',
                value: 100,
                metadata: { page: 'home' }
            });
            expect(TelemetryManager.queue[0].timestamp).toBeDefined();
        });

        test('should auto-flush when batch size reached', () => {
            TelemetryManager.enabled = true;
            TelemetryManager.apiUrl = 'http://localhost:8000/api/v1';
            TelemetryManager.batchSize = 3;
            
            global.fetch.mockResolvedValue({ ok: true });

            TelemetryManager.record('metric1', 1);
            TelemetryManager.record('metric2', 2);
            expect(TelemetryManager.queue).toHaveLength(2);
            
            TelemetryManager.record('metric3', 3);
            // Queue should be cleared after flush
            expect(TelemetryManager.queue).toHaveLength(0);
        });
    });

    describe('flush', () => {
        beforeEach(() => {
            TelemetryManager.apiUrl = 'http://localhost:8000/api/v1';
        });

        test('should not flush empty queue', async () => {
            await TelemetryManager.flush();
            expect(global.fetch).not.toHaveBeenCalled();
        });

        test('should send metrics to API', async () => {
            global.fetch.mockResolvedValueOnce({ ok: true });
            
            TelemetryManager.queue = [
                { metric: 'test', value: 100, timestamp: Date.now() }
            ];
            
            await TelemetryManager.flush();
            
            expect(global.fetch).toHaveBeenCalledWith(
                'http://localhost:8000/api/v1/telemetry/response-times',
                expect.objectContaining({
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' }
                })
            );
        });

        test('should clear queue after successful flush', async () => {
            global.fetch.mockResolvedValueOnce({ ok: true });
            
            TelemetryManager.queue = [{ metric: 'test', value: 100 }];
            await TelemetryManager.flush();
            
            expect(TelemetryManager.queue).toHaveLength(0);
        });

        test('should re-queue on failure', async () => {
            global.fetch.mockRejectedValueOnce(new Error('Network error'));
            
            TelemetryManager.queue = [{ metric: 'test', value: 100 }];
            await TelemetryManager.flush();
            
            expect(TelemetryManager.queue).toHaveLength(1);
        });
    });

    describe('timer', () => {
        test('should flush periodically', () => {
            TelemetryManager.apiUrl = 'http://localhost:8000/api/v1';
            TelemetryManager.enabled = true;
            TelemetryManager.queue = [{ metric: 'test', value: 1 }];
            
            global.fetch.mockResolvedValue({ ok: true });
            
            TelemetryManager.startFlushTimer();
            
            jest.advanceTimersByTime(30000);
            
            expect(global.fetch).toHaveBeenCalled();
        });
    });
});
