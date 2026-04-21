# Client Configuration

The Plexichat client uses Python's `dotenv` library for configuration, which loads environment variables from a `.env` file. This is different from the server's YAML-based configuration with interpolation, but provides similar functionality.

## Configuration File

The client configuration is defined in `config.py` and loads environment variables from a `.env` file in the project root.

### Example .env File

```bash
# Flask Configuration
SECRET_KEY=your-secret-key-here
CLIENT_HOST=127.0.0.1
CLIENT_PORT=5000
DEBUG=false

# Server Configuration
DEFAULT_SERVER_ADDRESS=https://api.plexichat.com
ALLOW_PRIVATE_SERVER_ADDRESS=true
ALLOWED_SERVER_HOSTS=
CLIENT_PUBLIC_ORIGIN=https://your-client-origin.com

# UI Configuration
HIDE_SERVER_ADDRESS_FIELD=true

# OAuth Configuration
OAUTH_GOOGLE_ENABLED=false
OAUTH_GITHUB_ENABLED=false
OAUTH_MICROSOFT_ENABLED=false
```

## Configuration Options

### Flask Configuration

- **SECRET_KEY**: Secret key for session encryption. Generate a secure key for production.
- **CLIENT_HOST**: Host to bind the Flask server (default: 127.0.0.1)
- **CLIENT_PORT**: Port to bind the Flask server (default: 5000)
- **DEBUG**: Enable debug mode (default: false)

### Server Configuration

- **DEFAULT_SERVER_ADDRESS**: Default Plexichat server URL
- **ALLOW_PRIVATE_SERVER_ADDRESS**: Allow users to specify private server addresses
- **ALLOWED_SERVER_HOSTS**: Comma-separated list of allowed server hosts (empty = any)
- **CLIENT_PUBLIC_ORIGIN**: Public origin of the client (for CSP configuration)

### UI Configuration

- **HIDE_SERVER_ADDRESS_FIELD**: Hide the server address input field (for single-server deployments)

### OAuth Configuration

- **OAUTH_GOOGLE_ENABLED**: Enable Google OAuth login
- **OAUTH_GITHUB_ENABLED**: Enable GitHub OAuth login
- **OAUTH_MICROSOFT_ENABLED**: Enable Microsoft OAuth login

## Security Notes

- **SECRET_KEY**: Must be set to a secure random value in production. The client will generate a temporary key if not set, but sessions will be invalidated on restart.
- **HTTPS**: Use HTTPS in production to secure all communications.
- **CORS**: Configure ALLOWED_SERVER_HOSTS to restrict which servers the client can connect to.

## Differences from Server Configuration

The server uses YAML configuration with `${VAR}` interpolation syntax, while the client uses Python's `dotenv` library with `os.getenv()`. Both approaches:

- Keep secrets out of version control
- Support environment-specific configuration
- Provide default values for optional settings

The client's approach is appropriate for a Flask application, while the server's approach is better suited for complex hierarchical configuration.
