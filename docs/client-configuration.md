# Client Configuration

The Plexichat client is a Vite-built static site served by Nginx. Configuration is handled at build time via environment variables and at runtime via Nginx headers and JavaScript configuration.

## Build-Time Configuration

Environment variables used during `npm run build`:

### Example .env File

```bash
# Server Configuration (used at build time)
DEFAULT_SERVER_ADDRESS=https://api.plexichat.com
HIDE_SERVER_ADDRESS_FIELD=true
```

## Build-Time Configuration Options

- **DEFAULT_SERVER_ADDRESS**: Default Plexichat server URL to use on login page (default: https://api.plexichat.com)
- **HIDE_SERVER_ADDRESS_FIELD**: Hide the server address input field for single-server deployments (default: true)

## Runtime Configuration

Runtime configuration is handled through:

### Nginx Headers

Nginx can pass configuration via HTTP headers:

```nginx
# Example header-based configuration
add_header X-Default-Server-Address "https://api.plexichat.com" always;
```

### API Proxy Configuration

Configure API proxying in Nginx:

```nginx
location /api/ {
    proxy_pass https://api.example.com/api/;
    # Forward headers for proper CORS and origin detection
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location /ws/ {
    proxy_pass https://api.example.com/ws/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## Security Notes

- **HTTPS**: Use HTTPS in production to secure all communications.
- **CSP Headers**: Configure Content Security Policy in Nginx to control where resources can be loaded from.
- **CORS**: If the API is on a different domain, ensure CORS is properly configured on the backend.
- **Static Asset Caching**: Use cache-control headers for static assets to improve performance.

## Differences from Server Configuration

The server uses YAML configuration with `${VAR}` interpolation syntax and environment variables. The client uses:

- Build-time environment variables (injected during `npm run build`)
- Runtime Nginx headers and proxy configuration
- Client-side localStorage for user preferences
