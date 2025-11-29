"""PlexiChat WebSocket Client - Handles real-time gateway connection."""
import json
import threading
import time
from typing import Callable, Dict, Any, Optional
import websocket
import config


class GatewayOpcodes:
    """WebSocket gateway opcodes."""
    DISPATCH = 0
    HEARTBEAT = 1
    IDENTIFY = 2
    PRESENCE_UPDATE = 3
    VOICE_STATE_UPDATE = 4
    RESUME = 6
    RECONNECT = 7
    REQUEST_GUILD_MEMBERS = 8
    INVALID_SESSION = 9
    HELLO = 10
    HEARTBEAT_ACK = 11
    SERVER_STATUS = 12
    VERSION_CHECK = 13


class PlexiChatGateway:
    """WebSocket gateway client for real-time events."""
    
    def __init__(self, gateway_url: str = None):
        self.gateway_url = gateway_url or config.WS_GATEWAY_URL
        self.ws: Optional[websocket.WebSocketApp] = None
        self.token: Optional[str] = None
        self.session_id: Optional[str] = None
        self.sequence: Optional[int] = None
        self.heartbeat_interval: int = 45000
        self.heartbeat_thread: Optional[threading.Thread] = None
        self.connected = False
        self.should_reconnect = True
        
        # Event handlers
        self._event_handlers: Dict[str, list] = {}
        self._on_ready: Optional[Callable] = None
        self._on_error: Optional[Callable] = None
        self._on_close: Optional[Callable] = None
    
    def on(self, event: str, handler: Callable):
        """Register an event handler."""
        if event not in self._event_handlers:
            self._event_handlers[event] = []
        self._event_handlers[event].append(handler)
    
    def off(self, event: str, handler: Callable = None):
        """Remove an event handler."""
        if event in self._event_handlers:
            if handler:
                self._event_handlers[event].remove(handler)
            else:
                self._event_handlers[event] = []
    
    def _emit(self, event: str, data: Any):
        """Emit an event to all registered handlers."""
        if event in self._event_handlers:
            for handler in self._event_handlers[event]:
                try:
                    handler(data)
                except Exception as e:
                    print(f"Error in event handler for {event}: {e}")
    
    def connect(self, token: str):
        """Connect to the gateway."""
        self.token = token
        self.should_reconnect = True
        
        self.ws = websocket.WebSocketApp(
            self.gateway_url,
            on_open=self._on_ws_open,
            on_message=self._on_ws_message,
            on_error=self._on_ws_error,
            on_close=self._on_ws_close
        )
        
        # Run in a separate thread
        ws_thread = threading.Thread(target=self.ws.run_forever, daemon=True)
        ws_thread.start()
    
    def disconnect(self):
        """Disconnect from the gateway."""
        self.should_reconnect = False
        self.connected = False
        if self.ws:
            self.ws.close()
    
    def _on_ws_open(self, ws):
        """Handle WebSocket connection opened."""
        print("Gateway connection opened")
        self.connected = True
    
    def _on_ws_message(self, ws, message):
        """Handle incoming WebSocket message."""
        try:
            payload = json.loads(message)
            op = payload.get("op")
            data = payload.get("d")
            
            if payload.get("s"):
                self.sequence = payload["s"]
            
            if op == GatewayOpcodes.HELLO:
                self._handle_hello(data)
            elif op == GatewayOpcodes.HEARTBEAT_ACK:
                pass  # Heartbeat acknowledged
            elif op == GatewayOpcodes.DISPATCH:
                self._handle_dispatch(payload)
            elif op == GatewayOpcodes.INVALID_SESSION:
                self._handle_invalid_session(data)
            elif op == GatewayOpcodes.RECONNECT:
                self._handle_reconnect()
            elif op == GatewayOpcodes.SERVER_STATUS:
                self._emit("SERVER_STATUS", data)
            elif op == GatewayOpcodes.VERSION_CHECK:
                self._emit("VERSION_CHECK", data)
        except Exception as e:
            print(f"Error processing message: {e}")

    
    def _on_ws_error(self, ws, error):
        """Handle WebSocket error."""
        print(f"Gateway error: {error}")
        self._emit("error", {"error": str(error)})
        if self._on_error:
            self._on_error(error)
    
    def _on_ws_close(self, ws, close_status_code, close_msg):
        """Handle WebSocket connection closed."""
        print(f"Gateway closed: {close_status_code} - {close_msg}")
        self.connected = False
        self._emit("close", {"code": close_status_code, "message": close_msg})
        
        if self._on_close:
            self._on_close(close_status_code, close_msg)
        
        # Attempt reconnection for resumable codes
        if self.should_reconnect and close_status_code not in [4004, 4010, 4011, 4012, 4013, 4014, 4015]:
            time.sleep(5)
            self.connect(self.token)
    
    def _handle_hello(self, data):
        """Handle HELLO opcode."""
        self.heartbeat_interval = data.get("heartbeat_interval", 45000)
        self._start_heartbeat()
        self._send_identify()
    
    def _handle_dispatch(self, payload):
        """Handle DISPATCH opcode."""
        event_name = payload.get("t")
        data = payload.get("d")
        
        if event_name == "READY":
            self.session_id = data.get("session_id")
            if self._on_ready:
                self._on_ready(data)
        
        self._emit(event_name, data)
    
    def _handle_invalid_session(self, resumable):
        """Handle INVALID_SESSION opcode."""
        if resumable:
            time.sleep(2)
            self._send_resume()
        else:
            self.session_id = None
            self.sequence = None
            time.sleep(2)
            self._send_identify()
    
    def _handle_reconnect(self):
        """Handle RECONNECT opcode."""
        self.ws.close()
    
    def _start_heartbeat(self):
        """Start the heartbeat loop."""
        def heartbeat_loop():
            while self.connected:
                self._send_heartbeat()
                time.sleep(self.heartbeat_interval / 1000)
        
        self.heartbeat_thread = threading.Thread(target=heartbeat_loop, daemon=True)
        self.heartbeat_thread.start()
    
    def _send(self, op: int, data: Any = None):
        """Send a payload to the gateway."""
        if self.ws and self.connected:
            payload = {"op": op}
            if data is not None:
                payload["d"] = data
            self.ws.send(json.dumps(payload))
    
    def _send_heartbeat(self):
        """Send a heartbeat."""
        self._send(GatewayOpcodes.HEARTBEAT, self.sequence)
    
    def _send_identify(self):
        """Send IDENTIFY payload."""
        self._send(GatewayOpcodes.IDENTIFY, {
            "token": self.token,
            "properties": {
                "os": "web",
                "browser": config.CLIENT_NAME,
                "device": config.CLIENT_NAME
            },
            "compress": False,
            "intents": 513
        })
    
    def _send_resume(self):
        """Send RESUME payload."""
        self._send(GatewayOpcodes.RESUME, {
            "token": self.token,
            "session_id": self.session_id,
            "seq": self.sequence
        })
    
    def update_presence(self, status: str, custom_status: str = None, custom_emoji: str = None):
        """Update presence via gateway."""
        data = {"status": status}
        if custom_status:
            data["custom_status"] = custom_status
        if custom_emoji:
            data["custom_emoji"] = custom_emoji
        self._send(GatewayOpcodes.PRESENCE_UPDATE, data)
    
    def set_on_ready(self, handler: Callable):
        """Set the ready handler."""
        self._on_ready = handler
    
    def set_on_error(self, handler: Callable):
        """Set the error handler."""
        self._on_error = handler
    
    def set_on_close(self, handler: Callable):
        """Set the close handler."""
        self._on_close = handler
