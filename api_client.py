"""PlexiChat API Client - Handles all REST API interactions."""
import requests
from typing import Optional, Dict, Any, List
from urllib.parse import urljoin
import config


class PlexiChatAPI:
    """Complete API client for PlexiChat server."""
    
    def __init__(self, base_url: str = None):
        self.base_url = base_url or config.API_BASE_URL
        self.token: Optional[str] = None
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
    
    def _url(self, endpoint: str) -> str:
        return urljoin(self.base_url + "/", endpoint.lstrip("/"))
    
    def _headers(self) -> Dict[str, str]:
        headers = {}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers
    
    def _request(self, method: str, endpoint: str, **kwargs) -> Dict[str, Any]:
        """Make an API request with error handling."""
        url = self._url(endpoint)
        headers = {**self._headers(), **kwargs.pop("headers", {})}
        
        try:
            response = self.session.request(method, url, headers=headers, **kwargs)
            
            # Handle rate limiting
            if response.status_code == 429:
                return {
                    "error": {
                        "code": 429,
                        "message": "Rate limited",
                        "retry_after": response.json().get("error", {}).get("retry_after", 1)
                    }
                }
            
            if response.status_code == 204:
                return {"success": True}
            
            return response.json() if response.content else {"success": True}
        except requests.RequestException as e:
            return {"error": {"code": 0, "message": str(e)}}
        except Exception as e:
            return {"error": {"code": 0, "message": f"Unexpected error: {str(e)}"}}
    
    def set_token(self, token: str):
        """Set the authentication token."""
        self.token = token
    
    def clear_token(self):
        """Clear the authentication token."""
        self.token = None

    # ==================== Health & Version ====================
    
    def health(self) -> Dict[str, Any]:
        """Check API health status."""
        return self._request("GET", "/health")
    
    def get_version(self) -> Dict[str, Any]:
        """Get server version information."""
        return self._request("GET", "/version")
    
    def negotiate_version(self, client_version: str = None) -> Dict[str, Any]:
        """Negotiate version compatibility."""
        return self._request("POST", "/version/negotiate", json={
            "client_version": client_version or config.CLIENT_VERSION,
            "supported_versions": [config.CLIENT_VERSION]
        })
    
    def get_status(self) -> Dict[str, Any]:
        """Get server operational status."""
        return self._request("GET", "/status")


    # ==================== Authentication ====================
    
    def register(self, username: str, email: str, password: str) -> Dict[str, Any]:
        """Register a new user account."""
        result = self._request("POST", "/auth/register", json={
            "username": username,
            "email": email,
            "password": password
        })
        if result.get("token"):
            self.token = result["token"]
        return result
    
    def login(self, username: str, password: str) -> Dict[str, Any]:
        """Authenticate a user."""
        result = self._request("POST", "/auth/login", json={
            "username": username,
            "password": password
        })
        if result.get("token"):
            self.token = result["token"]
        return result
    
    def verify_2fa(self, challenge_token: str, code: str) -> Dict[str, Any]:
        """Complete two-factor authentication."""
        result = self._request("POST", "/auth/2fa", json={
            "challenge_token": challenge_token,
            "code": code
        })
        if result.get("token"):
            self.token = result["token"]
        return result
    
    def logout(self) -> Dict[str, Any]:
        """Logout current session."""
        result = self._request("POST", "/auth/logout")
        self.clear_token()
        return result

    # ==================== Users ====================
    
    def get_me(self) -> Dict[str, Any]:
        """Get current authenticated user."""
        return self._request("GET", "/users/@me")
    
    def update_me(self, username: str = None, email: str = None, 
                  avatar_url: str = None, password: str = None,
                  current_password: str = None) -> Dict[str, Any]:
        """Update current user profile."""
        data = {}
        if username: data["username"] = username
        if email: data["email"] = email
        if avatar_url: data["avatar_url"] = avatar_url
        if password:
            data["password"] = password
            data["current_password"] = current_password
        return self._request("PATCH", "/users/@me", json=data)
    
    def get_user(self, user_id: str) -> Dict[str, Any]:
        """Get public user information."""
        return self._request("GET", f"/users/{user_id}")

    # ==================== Presence ====================
    
    def update_presence(self, status: str, custom_status: str = None,
                        custom_emoji: str = None) -> Dict[str, Any]:
        """Update current user's presence."""
        data = {"status": status}
        if custom_status: data["custom_status"] = custom_status
        if custom_emoji: data["custom_emoji"] = custom_emoji
        return self._request("PUT", "/users/@me/presence", json=data)
    
    def get_presence(self, user_id: str) -> Dict[str, Any]:
        """Get a user's presence."""
        return self._request("GET", f"/users/{user_id}/presence")

    # ==================== Servers ====================
    
    def get_servers(self) -> List[Dict[str, Any]]:
        """Get all servers the user is a member of."""
        return self._request("GET", "/servers")
    
    def create_server(self, name: str, description: str = None,
                      icon_url: str = None) -> Dict[str, Any]:
        """Create a new server."""
        data = {"name": name}
        if description: data["description"] = description
        if icon_url: data["icon_url"] = icon_url
        return self._request("POST", "/servers", json=data)
    
    def get_server(self, server_id: str) -> Dict[str, Any]:
        """Get server details."""
        return self._request("GET", f"/servers/{server_id}")
    
    def update_server(self, server_id: str, name: str = None,
                      description: str = None, icon_url: str = None) -> Dict[str, Any]:
        """Update server settings."""
        data = {}
        if name: data["name"] = name
        if description: data["description"] = description
        if icon_url: data["icon_url"] = icon_url
        return self._request("PATCH", f"/servers/{server_id}", json=data)
    
    def delete_server(self, server_id: str) -> Dict[str, Any]:
        """Delete a server."""
        return self._request("DELETE", f"/servers/{server_id}")
    
    def get_server_channels(self, server_id: str) -> List[Dict[str, Any]]:
        """Get all channels in a server."""
        return self._request("GET", f"/servers/{server_id}/channels")


    # ==================== Channels ====================
    
    def get_channel(self, channel_id: str) -> Dict[str, Any]:
        """Get channel details."""
        return self._request("GET", f"/channels/{channel_id}")
    
    def update_channel(self, channel_id: str, name: str = None, topic: str = None,
                       position: int = None, nsfw: bool = None,
                       slowmode_seconds: int = None) -> Dict[str, Any]:
        """Update channel settings."""
        data = {}
        if name is not None: data["name"] = name
        if topic is not None: data["topic"] = topic
        if position is not None: data["position"] = position
        if nsfw is not None: data["nsfw"] = nsfw
        if slowmode_seconds is not None: data["slowmode_seconds"] = slowmode_seconds
        return self._request("PATCH", f"/channels/{channel_id}", json=data)
    
    def delete_channel(self, channel_id: str) -> Dict[str, Any]:
        """Delete a channel."""
        return self._request("DELETE", f"/channels/{channel_id}")

    # ==================== Messages ====================
    
    def get_messages(self, channel_id: str, limit: int = 50,
                     before: str = None, after: str = None) -> List[Dict[str, Any]]:
        """Get messages in a channel."""
        params = {"limit": limit}
        if before: params["before"] = before
        if after: params["after"] = after
        return self._request("GET", f"/channels/{channel_id}/messages", params=params)
    
    def send_message(self, channel_id: str, content: str = None,
                     reply_to_id: str = None, attachments: List[Dict] = None,
                     embeds: List[Dict] = None) -> Dict[str, Any]:
        """Send a message to a channel."""
        data = {}
        if content: data["content"] = content
        if reply_to_id: data["reply_to_id"] = reply_to_id
        if attachments: data["attachments"] = attachments
        if embeds: data["embeds"] = embeds
        return self._request("POST", f"/channels/{channel_id}/messages", json=data)
    
    def get_message(self, channel_id: str, message_id: str) -> Dict[str, Any]:
        """Get a specific message."""
        return self._request("GET", f"/channels/{channel_id}/messages/{message_id}")
    
    def edit_message(self, channel_id: str, message_id: str, content: str) -> Dict[str, Any]:
        """Edit a message."""
        return self._request("PATCH", f"/channels/{channel_id}/messages/{message_id}",
                           json={"content": content})
    
    def delete_message(self, channel_id: str, message_id: str) -> Dict[str, Any]:
        """Delete a message."""
        return self._request("DELETE", f"/channels/{channel_id}/messages/{message_id}")

    # ==================== Reactions ====================
    
    def add_reaction(self, channel_id: str, message_id: str, emoji: str) -> Dict[str, Any]:
        """Add a reaction to a message."""
        return self._request("PUT", f"/channels/{channel_id}/messages/{message_id}/reactions/{emoji}")
    
    def remove_reaction(self, channel_id: str, message_id: str, emoji: str) -> Dict[str, Any]:
        """Remove your reaction from a message."""
        return self._request("DELETE", f"/channels/{channel_id}/messages/{message_id}/reactions/{emoji}")
    
    def get_reactions(self, channel_id: str, message_id: str) -> List[Dict[str, Any]]:
        """Get all reactions on a message."""
        return self._request("GET", f"/channels/{channel_id}/messages/{message_id}/reactions")
    
    def get_reaction_users(self, channel_id: str, message_id: str, emoji: str,
                           limit: int = 50, after: str = None) -> List[Dict[str, Any]]:
        """Get users who reacted with a specific emoji."""
        params = {"limit": limit}
        if after: params["after"] = after
        return self._request("GET", f"/channels/{channel_id}/messages/{message_id}/reactions/{emoji}",
                           params=params)

    # ==================== Relationships ====================
    
    def get_relationships(self) -> List[Dict[str, Any]]:
        """Get all relationships for current user."""
        return self._request("GET", "/relationships/@me")
    
    def send_friend_request(self, user_id: str, message: str = None) -> Dict[str, Any]:
        """Send a friend request."""
        data = {"user_id": user_id}
        if message: data["message"] = message
        return self._request("POST", "/relationships", json=data)
    
    def accept_friend_request(self, user_id: str) -> Dict[str, Any]:
        """Accept a friend request."""
        return self._request("PUT", f"/relationships/{user_id}/accept")
    
    def remove_relationship(self, user_id: str) -> Dict[str, Any]:
        """Remove a relationship."""
        return self._request("DELETE", f"/relationships/{user_id}")
    
    def block_user(self, user_id: str) -> Dict[str, Any]:
        """Block a user."""
        return self._request("POST", "/relationships/block", json={"user_id": user_id})

    # ==================== Webhooks ====================
    
    def create_webhook(self, channel_id: str, name: str, avatar_url: str = None) -> Dict[str, Any]:
        """Create a new webhook."""
        data = {"channel_id": channel_id, "name": name}
        if avatar_url: data["avatar_url"] = avatar_url
        return self._request("POST", "/webhooks", json=data)
    
    def get_webhook(self, webhook_id: str) -> Dict[str, Any]:
        """Get webhook details."""
        return self._request("GET", f"/webhooks/{webhook_id}")
    
    def delete_webhook(self, webhook_id: str) -> Dict[str, Any]:
        """Delete a webhook."""
        return self._request("DELETE", f"/webhooks/{webhook_id}")
    
    def execute_webhook(self, webhook_id: str, token: str, content: str = None,
                        username: str = None, avatar_url: str = None,
                        embeds: List[Dict] = None, wait: bool = False) -> Dict[str, Any]:
        """Execute a webhook (send a message)."""
        data = {}
        if content: data["content"] = content
        if username: data["username"] = username
        if avatar_url: data["avatar_url"] = avatar_url
        if embeds: data["embeds"] = embeds
        params = {"wait": "true"} if wait else {}
        return self._request("POST", f"/webhooks/{webhook_id}/{token}",
                           json=data, params=params)
