# Client configuration

You build the client with Vite, you serve static files with Nginx, and you configure the client at runtime. You do not rebuild for config changes.

## Runtime config file

You serve `/config.js` from the document root and you populate `window.PLEXICHAT_CONFIG`. You can read the source in `src/js/api/index.js:191`.

Create `public/config.js` or `/usr/share/nginx/html/config.js`:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com',
  hideServerField: true,
  defaultTheme: 'ocean'
};
```

| Key | Purpose |
| --- | --- |
| `serverUrl` | Default API URL for the login page |
| `hideServerField` | Hide the server input on login |
| `defaultTheme` | Theme before user sync (`dark`, `light`, `midnight`, `abyss`, `forest`, `ocean`, `sunset`, `nord`) |

You cache the active URL in `localStorage.plexichat_server_url`. You also accept `plexichat_server_address` for legacy clients. You choose the first valid absolute `http(s)` URL from the candidates.

## Build-time config with Vite

You set `root: "src"` in `vite.config.js` (`root`). You build to `dist/` with `vite build`. You set the dev proxy in `vite.config.js` (`server.proxy`) and the preview proxy in `vite.config.js` (`preview.proxy`).

| Proxy path | Target |
| --- | --- |
| `/api` | `http://127.0.0.1:5411` |
| `/health` | `http://127.0.0.1:5411` |
| `/gateway` | `http://127.0.0.1:5411` with `ws: true` |

You override the target with the `PLAYWRIGHT_BACKEND_URL` environment variable.

## Backend config keys

You configure the backend separately. You do not copy client keys to the server. Use these correct keys:

| Correct key | Incorrect key | Location |
| --- | --- | --- |
| `server.host` | `api.host` | `plexichat/src/config_defaults.py:82` |
| `api_prefix` | `prefix` | `plexichat/src/config_defaults.py:142` |
| `tls` | `api.ssl` | `plexichat/src/config_defaults.py:661` |
| `aiortc` (default) | `mediasoup` | `plexichat/src/config_defaults.py:429` |

Guidance:

- You set the host with `server.host`.
- You set the prefix with `api_prefix`. It defaults to `/api/v1`.
- You set TLS with `tls`, not `api.ssl`.
- You use `aiortc` for WebRTC by default. The server does not default to `mediasoup`.

## API proxy in Nginx

You proxy `/api/` to the backend and you proxy `/gateway` to the gateway.

```nginx
location /api/ {
    proxy_pass https://api.example.com/api/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location /gateway {
    proxy_pass https://api.example.com/gateway;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

You use `/gateway`, not `/ws`. You can verify the path in `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`).

## Gateway intents and opcodes

You send intents on `IDENTIFY`. You include:

- `1<<1` — `GUILD_MEMBERS`
- `1<<8` — `GUILD_PRESENCES`
- `1<<20` — `ARTIFACTS`
- `1<<21` — `SUMS`

You handle opcodes `50` and `60`–`68` for the encryption ratchet and real-time fabric. See `src/js/websocket.js:14`. Do not omit these opcodes or the `ARTIFACTS` and `SUMS` intents.

## Health endpoints

You expose these endpoints for monitoring:

| Endpoint | Purpose | Source |
| --- | --- | --- |
| `GET /health` | Basic health | `health` |
| `GET /api/v1/ready` | Readiness | `plexichat/src/api/routes/health.py:40` |

## localStorage preferences

You store preferences in `localStorage`:

| Key | Purpose |
| --- | --- |
| `plexichat_server_url` | Active backend URL |
| `plexichat-theme` | Theme name |
| `plexichat-accent` | Accent color |
| `plexichat_api_cache` | Persistent API cache |

## Security notes

Follow these rules in production:

- You use `https://` for `serverUrl` and `wss://` for the gateway.
- You set CSP headers as shown in `nginx.conf.example`.
- You set `connect-src` to `https://api.plexichat.com` and `wss://api.plexichat.com`.
  With the nginx image, set `PLEXICHAT_CONNECT_SRC` instead of editing the
  image: `PLEXICHAT_CONNECT_SRC="'self' https://api.example.com wss://api.example.com"`.
  It defaults to `'self'`, which only covers a same-origin `serverUrl`.
- You keep `script-src` at `'self'`: no `unsafe-inline`, no `unsafe-eval`, and no
  third-party CDN host (jsQR is bundled from npm).
- You do not configure CORS in Nginx. You let the backend handle CORS.

## Differences between client and server config

| Area | Client | Server |
| --- | --- | --- |
| File | `/config.js` with `window.PLEXICHAT_CONFIG` | YAML with `${VAR}` |
| Scope | Browser `localStorage` for user choices | `plexichat/src/config_defaults.py` |
| Rebuild | No rebuild needed | Restart required |
