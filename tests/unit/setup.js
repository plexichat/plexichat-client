/**
 * Jest test setup file
 */

// Mock localStorage
const localStorageMock = {
    store: {},
    getItem: jest.fn((key) => localStorageMock.store[key] || null),
    setItem: jest.fn((key, value) => { localStorageMock.store[key] = value; }),
    removeItem: jest.fn((key) => { delete localStorageMock.store[key]; }),
    clear: jest.fn(() => { localStorageMock.store = {}; })
};
Object.defineProperty(window, 'localStorage', { value: localStorageMock });

// Mock sessionStorage
const sessionStorageMock = {
    store: {},
    getItem: jest.fn((key) => sessionStorageMock.store[key] || null),
    setItem: jest.fn((key, value) => { sessionStorageMock.store[key] = value; }),
    removeItem: jest.fn((key) => { delete sessionStorageMock.store[key]; }),
    clear: jest.fn(() => { sessionStorageMock.store = {}; })
};
Object.defineProperty(window, 'sessionStorage', { value: sessionStorageMock });

// Mock fetch
global.fetch = jest.fn();

// Mock WebSocket
global.WebSocket = jest.fn().mockImplementation(() => ({
    send: jest.fn(),
    close: jest.fn(),
    readyState: 1,
    OPEN: 1,
    CLOSED: 3
}));

// Mock IndexedDB
const indexedDBMock = {
    open: jest.fn().mockReturnValue({
        result: {
            createObjectStore: jest.fn(),
            transaction: jest.fn().mockReturnValue({
                objectStore: jest.fn().mockReturnValue({
                    put: jest.fn(),
                    get: jest.fn(),
                    delete: jest.fn()
                })
            })
        },
        onerror: null,
        onsuccess: null,
        onupgradeneeded: null
    })
};
Object.defineProperty(window, 'indexedDB', { value: indexedDBMock });

// Reset mocks before each test
beforeEach(() => {
    jest.clearAllMocks();
    localStorageMock.store = {};
    sessionStorageMock.store = {};
    global.fetch.mockReset();
});
