"""PlexiChat API Client - Handles all REST API interactions."""
import requests
import base64
from typing import Optional, Dict, Any, List
from urllib.parse import urljoin
import config


class PlexiChatAPI:
    """Complete API client for PlexiChat server with full API coverage."""
    
    def __init__(self, base_url: str = None):
        self.base_url = base_url or config.API_BASE_URL
        self.token: Optional[str] = None
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        self.timeout = 10  # Reduced timeout for faster failure detection
    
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
            response = self.session.request(
                method, url, headers=headers, timeout=self.timeout, **kwargs
            )
            
            # Store rate limit headers
            self._last_rate_limit = {
                "limit": response.headers.get("X-RateLimit-Limit"),
                "remaining": response.headers.get("X-RateLimit-Remaining"),
                "reset": response.headers.get("X-RateLimit-Reset"),
                "bucket": response.headers.get("X-RateLimit-Bucket"),
            }
            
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
    
    def _upload(self, endpoint: str, file_path: str = None, file_data: bytes = None,
                filename: str = None, content_type: str = None) -> Dict[str, Any]:
        """Upload a file to the API."""
        url = self._url(endpoint)
        headers = self._headers()
        headers.pop("Content-Type", None)  # Let requests set multipart boundary
        
        try:
            if file_path:
                with open(file_path, 'rb') as f:
                    files = {'file': (filename or file_path.split('/')[-1], f, content_type)}
                    response = self.session.post(url, headers=headers, files=files, timeout=60)
            elif file_data:
                files = {'file': (filename or 'upload', file_data, content_type)}
                response = self.session.post(url, headers=headers, files=files, timeout=60)
            else:
                return {"error": {"code": 400, "message": "No file provided"}}
            
            if response.status_code == 429:
                return {"error": {"code": 429, "message": "Rate limited"}}
            
            return response.json() if response.content else {"success": True}
        except Exception as e:
            return {"error": {"code": 0, "message": str(e)}}
    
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
                        embeds: List[Dict] = None, wait: bool = False,
                        thread_id: str = None) -> Dict[str, Any]:
        """Execute a webhook (send a message)."""
        data = {}
        if content: data["content"] = content
        if username: data["username"] = username
        if avatar_url: data["avatar_url"] = avatar_url
        if embeds: data["embeds"] = embeds
        if thread_id: data["thread_id"] = thread_id
        params = {"wait": "true"} if wait else {}
        return self._request("POST", f"/webhooks/{webhook_id}/{token}",
                           json=data, params=params)

    # ==================== 2FA Management ====================
    
    def enable_2fa(self, password: str) -> Dict[str, Any]:
        """Enable 2FA - returns QR code and backup codes."""
        return self._request("POST", "/auth/2fa/enable", json={"password": password})
    
    def confirm_2fa(self, code: str) -> Dict[str, Any]:
        """Confirm 2FA setup with TOTP code."""
        return self._request("POST", "/auth/2fa/confirm", json={"code": code})
    
    def disable_2fa(self, password: str, code: str) -> Dict[str, Any]:
        """Disable 2FA."""
        return self._request("POST", "/auth/2fa/disable", json={
            "password": password,
            "code": code
        })
    
    def regenerate_backup_codes(self, password: str, code: str) -> Dict[str, Any]:
        """Regenerate 2FA backup codes."""
        return self._request("POST", "/auth/2fa/backup-codes", json={
            "password": password,
            "code": code
        })
    
    def get_2fa_status(self) -> Dict[str, Any]:
        """Get current 2FA status."""
        return self._request("GET", "/auth/2fa/status")

    # ==================== Sessions ====================
    
    def get_sessions(self) -> List[Dict[str, Any]]:
        """Get all active sessions."""
        return self._request("GET", "/auth/sessions")
    
    def revoke_session(self, session_id: str) -> Dict[str, Any]:
        """Revoke a specific session."""
        return self._request("DELETE", f"/auth/sessions/{session_id}")
    
    def revoke_all_sessions(self, except_current: bool = True) -> Dict[str, Any]:
        """Revoke all sessions."""
        return self._request("POST", "/auth/sessions/revoke-all", json={
            "except_current": except_current
        })

    # ==================== Media/Attachments ====================
    
    def upload_avatar(self, file_path: str = None, file_data: bytes = None) -> Dict[str, Any]:
        """Upload user avatar."""
        return self._upload("/users/@me/avatar", file_path, file_data,
                          content_type="image/png")
    
    def upload_server_icon(self, server_id: str, file_path: str = None,
                          file_data: bytes = None) -> Dict[str, Any]:
        """Upload server icon."""
        return self._upload(f"/servers/{server_id}/icon", file_path, file_data,
                          content_type="image/png")
    
    def upload_attachment(self, channel_id: str, file_path: str = None,
                         file_data: bytes = None, filename: str = None) -> Dict[str, Any]:
        """Upload a file attachment."""
        return self._upload(f"/channels/{channel_id}/attachments", file_path, file_data,
                          filename=filename)
    
    def get_attachment(self, attachment_id: str) -> Dict[str, Any]:
        """Get attachment metadata."""
        return self._request("GET", f"/attachments/{attachment_id}")
    
    def get_attachment_url(self, attachment_id: str, thumbnail: bool = False) -> str:
        """Get attachment download URL."""
        suffix = "/thumbnail" if thumbnail else ""
        return self._url(f"/attachments/{attachment_id}{suffix}")

    # ==================== Server Members ====================
    
    def get_server_members(self, server_id: str, limit: int = 100,
                          after: str = None) -> List[Dict[str, Any]]:
        """Get server members."""
        params = {"limit": limit}
        if after: params["after"] = after
        return self._request("GET", f"/servers/{server_id}/members", params=params)
    
    def get_server_member(self, server_id: str, user_id: str) -> Dict[str, Any]:
        """Get a specific server member."""
        return self._request("GET", f"/servers/{server_id}/members/{user_id}")
    
    def update_server_member(self, server_id: str, user_id: str,
                            nickname: str = None, roles: List[str] = None,
                            mute: bool = None, deaf: bool = None) -> Dict[str, Any]:
        """Update a server member."""
        data = {}
        if nickname is not None: data["nickname"] = nickname
        if roles is not None: data["roles"] = roles
        if mute is not None: data["mute"] = mute
        if deaf is not None: data["deaf"] = deaf
        return self._request("PATCH", f"/servers/{server_id}/members/{user_id}", json=data)
    
    def kick_member(self, server_id: str, user_id: str, reason: str = None) -> Dict[str, Any]:
        """Kick a member from server."""
        data = {"reason": reason} if reason else {}
        return self._request("DELETE", f"/servers/{server_id}/members/{user_id}", json=data)
    
    def ban_member(self, server_id: str, user_id: str, reason: str = None,
                  delete_message_days: int = 0) -> Dict[str, Any]:
        """Ban a member from server."""
        data = {"delete_message_days": delete_message_days}
        if reason: data["reason"] = reason
        return self._request("PUT", f"/servers/{server_id}/bans/{user_id}", json=data)
    
    def unban_member(self, server_id: str, user_id: str) -> Dict[str, Any]:
        """Unban a member from server."""
        return self._request("DELETE", f"/servers/{server_id}/bans/{user_id}")
    
    def get_bans(self, server_id: str) -> List[Dict[str, Any]]:
        """Get server ban list."""
        return self._request("GET", f"/servers/{server_id}/bans")

    # ==================== Roles ====================
    
    def get_roles(self, server_id: str) -> List[Dict[str, Any]]:
        """Get server roles."""
        return self._request("GET", f"/servers/{server_id}/roles")
    
    def create_role(self, server_id: str, name: str, color: int = None,
                   permissions: int = None, hoist: bool = False,
                   mentionable: bool = False) -> Dict[str, Any]:
        """Create a server role."""
        data = {"name": name, "hoist": hoist, "mentionable": mentionable}
        if color is not None: data["color"] = color
        if permissions is not None: data["permissions"] = permissions
        return self._request("POST", f"/servers/{server_id}/roles", json=data)
    
    def update_role(self, server_id: str, role_id: str, **kwargs) -> Dict[str, Any]:
        """Update a server role."""
        return self._request("PATCH", f"/servers/{server_id}/roles/{role_id}", json=kwargs)
    
    def delete_role(self, server_id: str, role_id: str) -> Dict[str, Any]:
        """Delete a server role."""
        return self._request("DELETE", f"/servers/{server_id}/roles/{role_id}")

    # ==================== Invites ====================
    
    def create_invite(self, channel_id: str, max_age: int = 86400,
                     max_uses: int = 0, temporary: bool = False) -> Dict[str, Any]:
        """Create a channel invite."""
        return self._request("POST", f"/channels/{channel_id}/invites", json={
            "max_age": max_age,
            "max_uses": max_uses,
            "temporary": temporary
        })
    
    def get_invite(self, invite_code: str) -> Dict[str, Any]:
        """Get invite information."""
        return self._request("GET", f"/channels/invites/{invite_code}")
    
    def delete_invite(self, invite_code: str) -> Dict[str, Any]:
        """Delete an invite."""
        return self._request("DELETE", f"/channels/invites/{invite_code}")
    
    def get_server_invites(self, server_id: str) -> List[Dict[str, Any]]:
        """Get all server invites."""
        return self._request("GET", f"/servers/{server_id}/invites")
    
    def join_server(self, invite_code: str) -> Dict[str, Any]:
        """Join a server via invite."""
        return self._request("POST", f"/channels/invites/{invite_code}")

    # ==================== Channel Management ====================
    
    def create_channel(self, server_id: str, name: str, channel_type: str = "text",
                      topic: str = None, category_id: str = None,
                      position: int = None, nsfw: bool = False) -> Dict[str, Any]:
        """Create a server channel."""
        data = {"name": name, "type": channel_type, "nsfw": nsfw}
        if topic: data["topic"] = topic
        if category_id: data["category_id"] = category_id
        if position is not None: data["position"] = position
        return self._request("POST", f"/servers/{server_id}/channels", json=data)
    
    def get_pinned_messages(self, channel_id: str) -> List[Dict[str, Any]]:
        """Get pinned messages in a channel."""
        return self._request("GET", f"/channels/{channel_id}/pins")
    
    def pin_message(self, channel_id: str, message_id: str) -> Dict[str, Any]:
        """Pin a message."""
        return self._request("PUT", f"/channels/{channel_id}/pins/{message_id}")
    
    def unpin_message(self, channel_id: str, message_id: str) -> Dict[str, Any]:
        """Unpin a message."""
        return self._request("DELETE", f"/channels/{channel_id}/pins/{message_id}")

    # ==================== Typing ====================
    
    def trigger_typing(self, channel_id: str) -> Dict[str, Any]:
        """Trigger typing indicator in a channel."""
        return self._request("POST", f"/channels/{channel_id}/typing")

    # ==================== DMs ====================
    
    def create_dm(self, user_id: str) -> Dict[str, Any]:
        """Create or get a DM channel with a user."""
        return self._request("POST", "/users/@me/channels", json={"recipient_id": user_id})
    
    def get_dm_channels(self) -> List[Dict[str, Any]]:
        """Get all DM channels."""
        return self._request("GET", "/users/@me/channels")

    # ==================== Search ====================
    
    def search_messages(self, channel_id: str = None, server_id: str = None,
                       content: str = None, author_id: str = None,
                       mentions: str = None, has: str = None,
                       before: str = None, after: str = None,
                       limit: int = 25) -> Dict[str, Any]:
        """Search messages."""
        params = {"limit": limit}
        if content: params["content"] = content
        if author_id: params["author_id"] = author_id
        if mentions: params["mentions"] = mentions
        if has: params["has"] = has
        if before: params["before"] = before
        if after: params["after"] = after
        
        if channel_id:
            return self._request("GET", f"/channels/{channel_id}/messages/search", params=params)
        elif server_id:
            return self._request("GET", f"/servers/{server_id}/messages/search", params=params)
        return {"error": {"code": 400, "message": "channel_id or server_id required"}}

    # ==================== Audit Log ====================
    
    def get_audit_log(self, server_id: str, user_id: str = None,
                     action_type: int = None, before: str = None,
                     limit: int = 50) -> Dict[str, Any]:
        """Get server audit log."""
        params = {"limit": limit}
        if user_id: params["user_id"] = user_id
        if action_type is not None: params["action_type"] = action_type
        if before: params["before"] = before
        return self._request("GET", f"/servers/{server_id}/audit-logs", params=params)

    # ==================== Emojis ====================
    
    def get_server_emojis(self, server_id: str) -> List[Dict[str, Any]]:
        """Get server custom emojis."""
        return self._request("GET", f"/servers/{server_id}/emojis")
    
    def create_emoji(self, server_id: str, name: str, image_data: bytes) -> Dict[str, Any]:
        """Create a custom emoji."""
        image_b64 = base64.b64encode(image_data).decode()
        return self._request("POST", f"/servers/{server_id}/emojis", json={
            "name": name,
            "image": f"data:image/png;base64,{image_b64}"
        })
    
    def delete_emoji(self, server_id: str, emoji_id: str) -> Dict[str, Any]:
        """Delete a custom emoji."""
        return self._request("DELETE", f"/servers/{server_id}/emojis/{emoji_id}")

    # ==================== User Settings ====================
    
    def get_settings(self) -> Dict[str, Any]:
        """Get all user settings."""
        return self._request("GET", "/users/@me/settings")
    
    def get_setting(self, key: str) -> Dict[str, Any]:
        """Get a specific setting by key."""
        return self._request("GET", f"/users/@me/settings/{key}")
    
    def set_setting(self, key: str, value: str) -> Dict[str, Any]:
        """Set a setting value (create or update)."""
        return self._request("PUT", f"/users/@me/settings/{key}", json={"value": value})
    
    def delete_setting(self, key: str) -> Dict[str, Any]:
        """Delete a setting."""
        return self._request("DELETE", f"/users/@me/settings/{key}")
