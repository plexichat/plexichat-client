/**
 * PlexiSum Collaboration
 * 
 * Real-time collaboration cursors and presence tracking.
 * Shows which users are viewing the workbook and where their cursors are.
 */

/**
 * CursorRegistry
 * 
 * Tracks remote user cursors for the current workbook.
 * Each cursor has a user id, username, color, position, and timestamp.
 */
export class CursorRegistry {
    constructor() {
        this._cursors = new Map(); // user_id -> cursor data
        this._colorIndex = 0;
        this._colors = [
            '#4a90d9', '#34d399', '#f59e0b', '#f87171',
            '#a78bfa', '#2dd4bf', '#fb7185', '#60a5fa',
            '#fbbf24', '#34d399'
        ];
    }
    
    /**
     * Update a user's cursor position
     * @param {number} userId - User id
     * @param {string} username - User name
     * @param {Object} position - {row, col, selection?}
     */
    updateCursor(userId, username, position) {
        const existing = this._cursors.get(userId);
        const color = existing?.color || this._colors[this._colorIndex++ % this._colors.length];
        
        this._cursors.set(userId, {
            userId,
            username,
            color,
            row: position.row,
            col: position.col,
            selection: position.selection || null,
            updatedAt: Date.now()
        });
    }
    
    /**
     * Remove a user's cursor (disconnected)
     * @param {number} userId - User id
     */
    removeCursor(userId) {
        this._cursors.delete(userId);
    }
    
    /**
     * Get all active cursors
     * @returns {Array} Array of cursor data
     */
    getCursors() {
        const now = Date.now();
        const staleTimeout = 30000; // 30 seconds
        
        const active = [];
        for (const [userId, cursor] of this._cursors) {
            // Remove stale cursors
            if (now - cursor.updatedAt > staleTimeout) {
                this._cursors.delete(userId);
                continue;
            }
            active.push({ ...cursor });
        }
        
        return active;
    }
    
    /**
     * Get cursor for a specific user
     * @param {number} userId - User id
     * @returns {Object|null} Cursor data or null
     */
    getCursor(userId) {
        return this._cursors.get(userId) || null;
    }
    
    /**
     * Clear all cursors
     */
    clear() {
        this._cursors.clear();
    }
}

/**
 * Render a cursor indicator element
 * @param {Object} cursor - Cursor data
 * @returns {HTMLElement} Cursor element
 */
export function renderCursorElement(cursor) {
    const el = document.createElement('div');
    el.className = 'plexisum-cursor';
    el.style.setProperty('--cursor-color', cursor.color);
    el.dataset.userId = String(cursor.userId);
    el.setAttribute('role', 'presentation');
    
    const label = document.createElement('span');
    label.className = 'plexisum-cursor-label';
    label.textContent = cursor.username || 'User ' + cursor.userId;
    label.style.backgroundColor = cursor.color;
    el.appendChild(label);
    
    return el;
}

/**
 * Calculate cursor pixel position within the grid
 * @param {Object} cursor - Cursor data
 * @param {number} cellWidth - Cell width in pixels
 * @param {number} cellHeight - Cell height in pixels
 * @param {number} headerHeight - Header height in pixels
 * @param {number} headerWidth - Header width in pixels
 * @returns {Object} {left, top} position
 */
export function cursorPixelPosition(cursor, cellWidth, cellHeight, headerHeight = 30, headerWidth = 50) {
    return {
        left: headerWidth + cursor.col * cellWidth,
        top: headerHeight + cursor.row * cellHeight
    };
}

/**
 * CollaborationSession
 * 
 * Manages the collaboration lifecycle: heartbeat, cursor broadcast,
 * and remote cursor rendering.
 */
export class CollaborationSession {
    constructor({ workbookId, userId, username, onPresenceChange }) {
        this.workbookId = workbookId;
        this.userId = userId;
        this.username = username;
        this.onPresenceChange = onPresenceChange;
        this.cursors = new CursorRegistry();
        this.heartbeatTimer = null;
        this.active = false;
    }
    
    /**
     * Start the collaboration session
     * @param {Function} sendPresence - Function to send presence updates
     */
    start(sendPresence) {
        if (this.active) return;
        this.active = true;
        this._sendPresence = sendPresence;
        
        // Heartbeat every 10 seconds
        this.heartbeatTimer = setInterval(() => {
            this._heartbeat();
        }, 10000);
        
        this._heartbeat();
    }
    
    /**
     * Stop the collaboration session
     */
    stop() {
        this.active = false;
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
        this.cursors.clear();
    }
    
    /**
     * Update local cursor position and broadcast
     * @param {Object} position - {row, col, selection?}
     */
    updateLocalCursor(position) {
        if (!this.active) return;
        this.cursors.updateCursor(this.userId, this.username, position);
        this._sendPresence?.({ type: 'cursor', position });
    }
    
    /**
     * Handle a remote presence message
     * @param {Object} message - Presence message
     */
    handleMessage(message) {
        if (!message || message.userId === this.userId) return;
        
        if (message.type === 'cursor') {
            this.cursors.updateCursor(message.userId, message.username, message.position);
            this.onPresenceChange?.();
        } else if (message.type === 'leave') {
            this.cursors.removeCursor(message.userId);
            this.onPresenceChange?.();
        }
    }
    
    /**
     * Heartbeat to keep presence alive
     * @private
     */
    _heartbeat() {
        if (!this.active) return;
        this._sendPresence?.({ type: 'heartbeat', position: this.lastPosition });
    }
    
    /**
     * Set last known position
     */
    set lastPosition(position) {
        this._lastPosition = position;
    }
    
    get lastPosition() {
        return this._lastPosition;
    }
}
