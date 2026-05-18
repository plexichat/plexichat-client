# Client Configuration

The Plexichat client is a Vite-built static site served by Nginx. Configuration is loaded dynamically at runtime via `/config.js` (populating `window.PLEXICHAT_CONFIG`). This ensures you can change configurations without rebuilding the static assets or Docker containers.

## Runtime Configuration Options (`config.js`)

The `/config.js` file is served from the Nginx document root and contains the configuration object:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com', // Default server URL pre-filled on the login page
  hideServerField: true,                  // Hide the server input field (useful for single-server setups)
  defaultTheme: 'ocean'                   // Default visual theme applied on first load
};
```

These parameters allow absolute flexibility:
- **serverUrl**: Specifies the target backend server. If provided, the value is cached in `localStorage` and automatically connected on page load.
- **hideServerField**: Hides the server address input to provide a branded single-server experience.
- **defaultTheme**: Customizes the landing look and feel before user options sync from the server.

### LocalStorage Preferences

At runtime, user-specific choices override defaults and are persisted locally:
- **plexichat_server_url**: Caches the active connected backend URL.

## API Proxy Configuration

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

- Dynamic runtime configuration via the served `/config.js` script.
- Client-side `localStorage` for user preferences and session caching.
