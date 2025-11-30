"""PlexiChat Web Client - Flask Application."""
from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from flask_socketio import SocketIO, emit
from functools import wraps
import config

# Define Client Version
CLIENT_VERSION = "a.1.0-1"
config.CLIENT_VERSION = CLIENT_VERSION

from api_client import PlexiChatAPI
from ws_client import PlexiChatGateway

app = Flask(__name__)
app.secret_key = config.SECRET_KEY
socketio = SocketIO(app, cors_allowed_origins="*")

# Store active gateways per session
active_gateways = {}


def get_api() -> PlexiChatAPI:
    """Get API client with current session token and server address."""
    # Get server address from session or use default
    server_address = session.get("server_address")
    if server_address:
        base_url = f"{server_address}/api/v1"
    else:
        base_url = config.API_BASE_URL
    
    api = PlexiChatAPI(base_url=base_url)
    if "token" in session:
        api.set_token(session["token"])
    return api


def login_required(f):
    """Decorator to require authentication."""
    @wraps(f)
    def decorated(*args, **kwargs):
        if "token" not in session:
            if request.is_json:
                return jsonify({"error": {"code": 401, "message": "Not authenticated"}}), 401
            return redirect(url_for("login_page"))
        return f(*args, **kwargs)
    return decorated


# ==================== Page Routes ====================

@app.route("/")
def index():
    """Home page - redirect to app or login."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return redirect(url_for("login_page"))


@app.route("/login")
def login_page():
    """Login page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("login.html")


@app.route("/register")
def register_page():
    """Registration page."""
    if "token" in session:
        return redirect(url_for("app_page"))
    return render_template("register.html")


@app.route("/app")
@login_required
def app_page():
    """Main application page."""
    # Get server address for direct API calls
    server_address = session.get("server_address")
    if server_address:
        api_url = f"{server_address}/api/v1"
        ws_url = server_address.replace("http://", "ws://").replace("https://", "wss://") + "/gateway"
    else:
        api_url = config.API_BASE_URL
        ws_url = config.WS_GATEWAY_URL if hasattr(config, 'WS_GATEWAY_URL') else None
    
    return render_template("app.html", 
                          api_url=api_url,
                          ws_url=ws_url or "",
                          token=session.get("token", ""),
                          direct_api="true")


@app.route("/settings")
@login_required
def settings_page():
    """User settings page."""
    return render_template("settings.html")


# ==================== Auth API Routes ====================

@app.route("/api/auth/register", methods=["POST"])
def api_register():
    """Register a new user."""
    data = request.json
    api = get_api()
    result = api.register(data["username"], data["email"], data["password"])
    
    if result.get("token"):
        session["token"] = result["token"]
        session["user"] = result.get("user")
    
    return jsonify(result)


@app.route("/api/auth/login", methods=["POST"])
def api_login():
    """Login user."""
    data = request.json
    api = get_api()
    result = api.login(data["username"], data["password"])
    
    if result.get("token"):
        session["token"] = result["token"]
        session["user"] = result.get("user")
    elif result.get("status") == "two_factor_required":
        session["challenge_token"] = result.get("challenge_token")
    
    return jsonify(result)


@app.route("/api/auth/2fa", methods=["POST"])
def api_2fa():
    """Complete 2FA verification."""
    data = request.json
    api = get_api()
    challenge_token = data.get("challenge_token") or session.get("challenge_token")
    result = api.verify_2fa(challenge_token, data["code"])
    
    if result.get("token"):
        session["token"] = result["token"]
        session["user"] = result.get("user")
        session.pop("challenge_token", None)
    
    return jsonify(result)


@app.route("/api/auth/logout", methods=["POST"])
@login_required
def api_logout():
    """Logout user."""
    api = get_api()
    result = api.logout()
    
    # Disconnect gateway
    sid = request.sid if hasattr(request, "sid") else None
    if sid and sid in active_gateways:
        active_gateways[sid].disconnect()
        del active_gateways[sid]
    
    session.clear()
    return jsonify(result)


# ==================== User API Routes ====================

@app.route("/api/users/@me", methods=["GET"])
@login_required
def api_get_me():
    """Get current user."""
    api = get_api()
    return jsonify(api.get_me())


@app.route("/api/users/@me", methods=["PATCH"])
@login_required
def api_update_me():
    """Update current user."""
    data = request.json
    api = get_api()
    return jsonify(api.update_me(**data))


@app.route("/api/users/<user_id>", methods=["GET"])
@login_required
def api_get_user(user_id):
    """Get user by ID."""
    api = get_api()
    return jsonify(api.get_user(user_id))


@app.route("/api/users/@me/presence", methods=["PUT"])
@login_required
def api_update_presence():
    """Update presence."""
    data = request.json
    api = get_api()
    return jsonify(api.update_presence(**data))


@app.route("/api/users/<user_id>/presence", methods=["GET"])
@login_required
def api_get_presence(user_id):
    """Get user presence."""
    api = get_api()
    return jsonify(api.get_presence(user_id))


# ==================== Server API Routes ====================

@app.route("/api/servers", methods=["GET"])
@login_required
def api_get_servers():
    """Get user's servers."""
    api = get_api()
    return jsonify(api.get_servers())


@app.route("/api/servers", methods=["POST"])
@login_required
def api_create_server():
    """Create a server."""
    data = request.json
    api = get_api()
    return jsonify(api.create_server(**data))


@app.route("/api/servers/<server_id>", methods=["GET"])
@login_required
def api_get_server(server_id):
    """Get server details."""
    api = get_api()
    return jsonify(api.get_server(server_id))


@app.route("/api/servers/<server_id>", methods=["PATCH"])
@login_required
def api_update_server(server_id):
    """Update server."""
    data = request.json
    api = get_api()
    return jsonify(api.update_server(server_id, **data))


@app.route("/api/servers/<server_id>", methods=["DELETE"])
@login_required
def api_delete_server(server_id):
    """Delete server."""
    api = get_api()
    return jsonify(api.delete_server(server_id))


@app.route("/api/servers/<server_id>/channels", methods=["GET"])
@login_required
def api_get_server_channels(server_id):
    """Get server channels."""
    api = get_api()
    return jsonify(api.get_server_channels(server_id))


# ==================== Channel API Routes ====================

@app.route("/api/channels/<channel_id>", methods=["GET"])
@login_required
def api_get_channel(channel_id):
    """Get channel details."""
    api = get_api()
    return jsonify(api.get_channel(channel_id))


@app.route("/api/channels/<channel_id>", methods=["PATCH"])
@login_required
def api_update_channel(channel_id):
    """Update channel."""
    data = request.json
    api = get_api()
    return jsonify(api.update_channel(channel_id, **data))


@app.route("/api/channels/<channel_id>", methods=["DELETE"])
@login_required
def api_delete_channel(channel_id):
    """Delete channel."""
    api = get_api()
    return jsonify(api.delete_channel(channel_id))


# ==================== Message API Routes ====================

@app.route("/api/channels/<channel_id>/messages", methods=["GET"])
@login_required
def api_get_messages(channel_id):
    """Get channel messages."""
    api = get_api()
    limit = request.args.get("limit", 50, type=int)
    before = request.args.get("before")
    after = request.args.get("after")
    return jsonify(api.get_messages(channel_id, limit, before, after))


@app.route("/api/channels/<channel_id>/messages", methods=["POST"])
@login_required
def api_send_message(channel_id):
    """Send a message."""
    data = request.json
    api = get_api()
    return jsonify(api.send_message(channel_id, **data))


@app.route("/api/channels/<channel_id>/messages/<message_id>", methods=["GET"])
@login_required
def api_get_message(channel_id, message_id):
    """Get a message."""
    api = get_api()
    return jsonify(api.get_message(channel_id, message_id))


@app.route("/api/channels/<channel_id>/messages/<message_id>", methods=["PATCH"])
@login_required
def api_edit_message(channel_id, message_id):
    """Edit a message."""
    data = request.json
    api = get_api()
    return jsonify(api.edit_message(channel_id, message_id, data["content"]))


@app.route("/api/channels/<channel_id>/messages/<message_id>", methods=["DELETE"])
@login_required
def api_delete_message(channel_id, message_id):
    """Delete a message."""
    api = get_api()
    return jsonify(api.delete_message(channel_id, message_id))


# ==================== Reaction API Routes ====================

@app.route("/api/channels/<channel_id>/messages/<message_id>/reactions", methods=["GET"])
@login_required
def api_get_reactions(channel_id, message_id):
    """Get message reactions."""
    api = get_api()
    return jsonify(api.get_reactions(channel_id, message_id))


@app.route("/api/channels/<channel_id>/messages/<message_id>/reactions/<emoji>", methods=["PUT"])
@login_required
def api_add_reaction(channel_id, message_id, emoji):
    """Add a reaction."""
    api = get_api()
    return jsonify(api.add_reaction(channel_id, message_id, emoji))


@app.route("/api/channels/<channel_id>/messages/<message_id>/reactions/<emoji>", methods=["DELETE"])
@login_required
def api_remove_reaction(channel_id, message_id, emoji):
    """Remove a reaction."""
    api = get_api()
    return jsonify(api.remove_reaction(channel_id, message_id, emoji))


@app.route("/api/channels/<channel_id>/messages/<message_id>/reactions/<emoji>/users", methods=["GET"])
@login_required
def api_get_reaction_users(channel_id, message_id, emoji):
    """Get users who reacted."""
    api = get_api()
    limit = request.args.get("limit", 50, type=int)
    after = request.args.get("after")
    return jsonify(api.get_reaction_users(channel_id, message_id, emoji, limit, after))


# ==================== Relationship API Routes ====================

@app.route("/api/relationships/@me", methods=["GET"])
@login_required
def api_get_relationships():
    """Get relationships."""
    api = get_api()
    return jsonify(api.get_relationships())


@app.route("/api/relationships", methods=["POST"])
@login_required
def api_send_friend_request():
    """Send friend request."""
    data = request.json
    api = get_api()
    return jsonify(api.send_friend_request(data["user_id"], data.get("message")))


@app.route("/api/relationships/<user_id>/accept", methods=["PUT"])
@login_required
def api_accept_friend_request(user_id):
    """Accept friend request."""
    api = get_api()
    return jsonify(api.accept_friend_request(user_id))


@app.route("/api/relationships/<user_id>", methods=["DELETE"])
@login_required
def api_remove_relationship(user_id):
    """Remove relationship."""
    api = get_api()
    return jsonify(api.remove_relationship(user_id))


@app.route("/api/relationships/block", methods=["POST"])
@login_required
def api_block_user():
    """Block a user."""
    data = request.json
    api = get_api()
    return jsonify(api.block_user(data["user_id"]))


# ==================== Webhook API Routes ====================

@app.route("/api/webhooks", methods=["POST"])
@login_required
def api_create_webhook():
    """Create a webhook."""
    data = request.json
    api = get_api()
    return jsonify(api.create_webhook(**data))


@app.route("/api/webhooks/<webhook_id>", methods=["GET"])
@login_required
def api_get_webhook(webhook_id):
    """Get webhook."""
    api = get_api()
    return jsonify(api.get_webhook(webhook_id))


@app.route("/api/webhooks/<webhook_id>", methods=["DELETE"])
@login_required
def api_delete_webhook(webhook_id):
    """Delete webhook."""
    api = get_api()
    return jsonify(api.delete_webhook(webhook_id))


@app.route("/api/webhooks/<webhook_id>/<token>", methods=["POST"])
def api_execute_webhook(webhook_id, token):
    """Execute webhook."""
    data = request.json
    api = get_api()
    wait = request.args.get("wait", "false").lower() == "true"
    return jsonify(api.execute_webhook(webhook_id, token, wait=wait, **data))


# ==================== Config API Routes ====================

@app.route("/api/config/server", methods=["POST"])
def api_set_server_config():
    """Set the server address."""
    data = request.json
    server_address = data.get("server_address", "").rstrip("/")
    if server_address:
        session["server_address"] = server_address
        return jsonify({"success": True, "server_address": server_address})
    return jsonify({"error": {"code": 400, "message": "Invalid server address"}}), 400


@app.route("/api/config/server", methods=["GET"])
def api_get_server_config():
    """Get the current server address."""
    server_address = session.get("server_address", config.API_BASE_URL.rsplit("/api", 1)[0])
    return jsonify({"server_address": server_address})


# ==================== 2FA Management Routes ====================

@app.route("/api/auth/2fa/enable", methods=["POST"])
@login_required
def api_enable_2fa():
    """Enable 2FA - returns QR code."""
    data = request.json
    api = get_api()
    return jsonify(api.enable_2fa(data.get("password", "")))


@app.route("/api/auth/2fa/confirm", methods=["POST"])
@login_required
def api_confirm_2fa():
    """Confirm 2FA setup."""
    data = request.json
    api = get_api()
    return jsonify(api.confirm_2fa(data.get("code", "")))


@app.route("/api/auth/2fa/disable", methods=["POST"])
@login_required
def api_disable_2fa():
    """Disable 2FA."""
    data = request.json
    api = get_api()
    return jsonify(api.disable_2fa(data.get("password", ""), data.get("code", "")))


@app.route("/api/auth/2fa/status", methods=["GET"])
@login_required
def api_2fa_status():
    """Get 2FA status."""
    api = get_api()
    return jsonify(api.get_2fa_status())


# ==================== Session Management Routes ====================

@app.route("/api/auth/sessions", methods=["GET"])
@login_required
def api_get_sessions():
    """Get all active sessions."""
    api = get_api()
    return jsonify(api.get_sessions())


@app.route("/api/auth/sessions/<session_id>", methods=["DELETE"])
@login_required
def api_revoke_session(session_id):
    """Revoke a session."""
    api = get_api()
    return jsonify(api.revoke_session(session_id))


# ==================== Media/Upload Routes ====================

@app.route("/api/users/@me/avatar", methods=["POST"])
@login_required
def api_upload_avatar():
    """Upload user avatar."""
    if "file" not in request.files:
        return jsonify({"error": {"code": 400, "message": "No file provided"}}), 400
    
    file = request.files["file"]
    api = get_api()
    return jsonify(api.upload_avatar(file_data=file.read()))


@app.route("/api/servers/<server_id>/icon", methods=["POST"])
@login_required
def api_upload_server_icon(server_id):
    """Upload server icon."""
    if "file" not in request.files:
        return jsonify({"error": {"code": 400, "message": "No file provided"}}), 400
    
    file = request.files["file"]
    api = get_api()
    return jsonify(api.upload_server_icon(server_id, file_data=file.read()))


@app.route("/api/channels/<channel_id>/attachments", methods=["POST"])
@login_required
def api_upload_attachment(channel_id):
    """Upload file attachment."""
    if "file" not in request.files:
        return jsonify({"error": {"code": 400, "message": "No file provided"}}), 400
    
    file = request.files["file"]
    api = get_api()
    return jsonify(api.upload_attachment(channel_id, file_data=file.read(), filename=file.filename))


# ==================== Server Member Routes ====================

@app.route("/api/servers/<server_id>/members", methods=["GET"])
@login_required
def api_get_server_members(server_id):
    """Get server members."""
    api = get_api()
    limit = request.args.get("limit", 100, type=int)
    after = request.args.get("after")
    return jsonify(api.get_server_members(server_id, limit, after))


@app.route("/api/servers/<server_id>/members/<user_id>", methods=["PATCH"])
@login_required
def api_update_member(server_id, user_id):
    """Update server member."""
    data = request.json
    api = get_api()
    return jsonify(api.update_server_member(server_id, user_id, **data))


@app.route("/api/servers/<server_id>/members/<user_id>", methods=["DELETE"])
@login_required
def api_kick_member(server_id, user_id):
    """Kick member from server."""
    api = get_api()
    reason = request.json.get("reason") if request.json else None
    return jsonify(api.kick_member(server_id, user_id, reason))


@app.route("/api/servers/<server_id>/bans/<user_id>", methods=["PUT"])
@login_required
def api_ban_member(server_id, user_id):
    """Ban member from server."""
    data = request.json or {}
    api = get_api()
    return jsonify(api.ban_member(server_id, user_id, data.get("reason"), data.get("delete_message_days", 0)))


@app.route("/api/servers/<server_id>/bans/<user_id>", methods=["DELETE"])
@login_required
def api_unban_member(server_id, user_id):
    """Unban member from server."""
    api = get_api()
    return jsonify(api.unban_member(server_id, user_id))


@app.route("/api/servers/<server_id>/bans", methods=["GET"])
@login_required
def api_get_bans(server_id):
    """Get server bans."""
    api = get_api()
    return jsonify(api.get_bans(server_id))


# ==================== Role Routes ====================

@app.route("/api/servers/<server_id>/roles", methods=["GET"])
@login_required
def api_get_roles(server_id):
    """Get server roles."""
    api = get_api()
    return jsonify(api.get_roles(server_id))


@app.route("/api/servers/<server_id>/roles", methods=["POST"])
@login_required
def api_create_role(server_id):
    """Create server role."""
    data = request.json
    api = get_api()
    return jsonify(api.create_role(server_id, **data))


@app.route("/api/servers/<server_id>/roles/<role_id>", methods=["PATCH"])
@login_required
def api_update_role(server_id, role_id):
    """Update server role."""
    data = request.json
    api = get_api()
    return jsonify(api.update_role(server_id, role_id, **data))


@app.route("/api/servers/<server_id>/roles/<role_id>", methods=["DELETE"])
@login_required
def api_delete_role(server_id, role_id):
    """Delete server role."""
    api = get_api()
    return jsonify(api.delete_role(server_id, role_id))


# ==================== Invite Routes ====================

@app.route("/api/channels/<channel_id>/invites", methods=["POST"])
@login_required
def api_create_invite(channel_id):
    """Create channel invite."""
    data = request.json or {}
    api = get_api()
    return jsonify(api.create_invite(
        channel_id,
        data.get("max_age", 86400),
        data.get("max_uses", 0),
        data.get("temporary", False)
    ))


@app.route("/api/invites/<invite_code>", methods=["GET"])
def api_get_invite(invite_code):
    """Get invite info."""
    api = get_api()
    return jsonify(api.get_invite(invite_code))


@app.route("/api/invites/<invite_code>", methods=["POST"])
@login_required
def api_join_server(invite_code):
    """Join server via invite."""
    api = get_api()
    return jsonify(api.join_server(invite_code))


@app.route("/api/invites/<invite_code>", methods=["DELETE"])
@login_required
def api_delete_invite(invite_code):
    """Delete invite."""
    api = get_api()
    return jsonify(api.delete_invite(invite_code))


@app.route("/api/servers/<server_id>/invites", methods=["GET"])
@login_required
def api_get_server_invites(server_id):
    """Get server invites."""
    api = get_api()
    return jsonify(api.get_server_invites(server_id))


# ==================== Channel Management Routes ====================

@app.route("/api/servers/<server_id>/channels", methods=["POST"])
@login_required
def api_create_channel(server_id):
    """Create server channel."""
    data = request.json
    api = get_api()
    return jsonify(api.create_channel(server_id, **data))


@app.route("/api/channels/<channel_id>/pins", methods=["GET"])
@login_required
def api_get_pins(channel_id):
    """Get pinned messages."""
    api = get_api()
    return jsonify(api.get_pinned_messages(channel_id))


@app.route("/api/channels/<channel_id>/pins/<message_id>", methods=["PUT"])
@login_required
def api_pin_message(channel_id, message_id):
    """Pin a message."""
    api = get_api()
    return jsonify(api.pin_message(channel_id, message_id))


@app.route("/api/channels/<channel_id>/pins/<message_id>", methods=["DELETE"])
@login_required
def api_unpin_message(channel_id, message_id):
    """Unpin a message."""
    api = get_api()
    return jsonify(api.unpin_message(channel_id, message_id))


@app.route("/api/channels/<channel_id>/typing", methods=["POST"])
@login_required
def api_typing(channel_id):
    """Trigger typing indicator."""
    api = get_api()
    return jsonify(api.trigger_typing(channel_id))


# ==================== DM Routes ====================

@app.route("/api/users/@me/channels", methods=["GET"])
@login_required
def api_get_dm_channels():
    """Get DM channels."""
    api = get_api()
    return jsonify(api.get_dm_channels())


@app.route("/api/users/@me/channels", methods=["POST"])
@login_required
def api_create_dm():
    """Create DM channel."""
    data = request.json
    api = get_api()
    return jsonify(api.create_dm(data.get("recipient_id")))


# ==================== Search Routes ====================

@app.route("/api/channels/<channel_id>/messages/search", methods=["GET"])
@login_required
def api_search_channel_messages(channel_id):
    """Search messages in channel."""
    api = get_api()
    return jsonify(api.search_messages(
        channel_id=channel_id,
        content=request.args.get("content"),
        author_id=request.args.get("author_id"),
        limit=request.args.get("limit", 25, type=int)
    ))


@app.route("/api/servers/<server_id>/messages/search", methods=["GET"])
@login_required
def api_search_server_messages(server_id):
    """Search messages in server."""
    api = get_api()
    return jsonify(api.search_messages(
        server_id=server_id,
        content=request.args.get("content"),
        author_id=request.args.get("author_id"),
        limit=request.args.get("limit", 25, type=int)
    ))


# ==================== Audit Log Routes ====================

@app.route("/api/servers/<server_id>/audit-logs", methods=["GET"])
@login_required
def api_get_audit_log(server_id):
    """Get server audit log."""
    api = get_api()
    return jsonify(api.get_audit_log(
        server_id,
        user_id=request.args.get("user_id"),
        action_type=request.args.get("action_type", type=int),
        limit=request.args.get("limit", 50, type=int)
    ))


# ==================== Emoji Routes ====================

@app.route("/api/servers/<server_id>/emojis", methods=["GET"])
@login_required
def api_get_emojis(server_id):
    """Get server emojis."""
    api = get_api()
    return jsonify(api.get_server_emojis(server_id))


@app.route("/api/servers/<server_id>/emojis", methods=["POST"])
@login_required
def api_create_emoji(server_id):
    """Create custom emoji."""
    if "file" not in request.files:
        return jsonify({"error": {"code": 400, "message": "No file provided"}}), 400
    
    file = request.files["file"]
    name = request.form.get("name", "emoji")
    api = get_api()
    return jsonify(api.create_emoji(server_id, name, file.read()))


@app.route("/api/servers/<server_id>/emojis/<emoji_id>", methods=["DELETE"])
@login_required
def api_delete_emoji(server_id, emoji_id):
    """Delete custom emoji."""
    api = get_api()
    return jsonify(api.delete_emoji(server_id, emoji_id))


# ==================== User Settings Routes ====================

@app.route("/api/users/@me/settings", methods=["GET"])
@login_required
def api_get_settings():
    """Get all user settings."""
    api = get_api()
    return jsonify(api.get_settings())


@app.route("/api/users/@me/settings/<key>", methods=["GET"])
@login_required
def api_get_setting(key):
    """Get a specific setting."""
    api = get_api()
    return jsonify(api.get_setting(key))


@app.route("/api/users/@me/settings/<key>", methods=["PUT"])
@login_required
def api_set_setting(key):
    """Set a setting value."""
    data = request.json
    api = get_api()
    return jsonify(api.set_setting(key, data.get("value", "")))


@app.route("/api/users/@me/settings/<key>", methods=["DELETE"])
@login_required
def api_delete_setting(key):
    """Delete a setting."""
    api = get_api()
    return jsonify(api.delete_setting(key))


# ==================== Status API Routes ====================

@app.route("/api/health", methods=["GET"])
def api_health():
    """Get API health."""
    api = get_api()
    return jsonify(api.health())


@app.route("/api/version", methods=["GET"])
def api_version():
    """Get server version."""
    api = get_api()
    return jsonify(api.get_version())


@app.route("/api/status", methods=["GET"])
def api_status():
    """Get server status."""
    api = get_api()
    return jsonify(api.get_status())


# ==================== WebSocket Events ====================

@socketio.on("connect")
def handle_connect():
    """Handle client connection."""
    if "token" in session:
        gateway = PlexiChatGateway()
        
        def on_ready(data):
            emit("ready", data)
        
        def forward_event(event_name):
            def handler(data):
                emit(event_name.lower(), data)
            return handler
        
        gateway.set_on_ready(on_ready)
        
        # Register event handlers
        events = [
            "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE",
            "PRESENCE_UPDATE", "MESSAGE_REACTION_ADD", "MESSAGE_REACTION_REMOVE",
            "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE",
            "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE",
            "GUILD_MEMBER_ADD", "GUILD_MEMBER_UPDATE", "GUILD_MEMBER_REMOVE",
            "RELATIONSHIP_ADD", "RELATIONSHIP_REMOVE",
            "SERVER_STATUS", "VERSION_CHECK"
        ]
        for event in events:
            gateway.on(event, forward_event(event))
        
        gateway.connect(session["token"])
        active_gateways[request.sid] = gateway
        emit("connected", {"status": "connected"})


@socketio.on("disconnect")
def handle_disconnect():
    """Handle client disconnection."""
    if request.sid in active_gateways:
        active_gateways[request.sid].disconnect()
        del active_gateways[request.sid]


@socketio.on("presence_update")
def handle_presence_update(data):
    """Handle presence update from client."""
    if request.sid in active_gateways:
        gateway = active_gateways[request.sid]
        gateway.update_presence(
            data.get("status", "online"),
            data.get("custom_status"),
            data.get("custom_emoji")
        )


if __name__ == "__main__":
    socketio.run(app, host=config.HOST, port=config.PORT, debug=config.DEBUG)
