# Deployment guide — Plexichat client

You deploy the Plexichat client as static files. You serve the files with Nginx and you proxy API and gateway requests to the backend.

## Before you begin

You need:

- Nginx 1.14 or newer
- A domain name
- A running API backend
- Python 3.14 on the backend
- Postgres 18 on the backend
- Valkey 9.1.1 on the backend

You check the client version in `plexichat-client/package.json:3`. The current version is `1.0.0a158`.

## Step 1: Download the release

1. Open GitLab Releases.
2. Download `dist.zip` for your target version.
3. Verify the version matches `package.json:3`.

## Step 2: Prepare the server

You create the web root:

```bash
sudo mkdir -p /var/www/plexichat-client/dist
sudo chown www-data:www-data /var/www/plexichat-client
```

## Step 3: Extract the artifact

```bash
cd /tmp
wget <release_download_url>/dist.zip
unzip dist.zip -d /var/www/plexichat-client/dist
```

You confirm `dist/index.html` exists after extraction.

## Step 4: Configure Nginx

You copy `plexichat-client/nginx.conf.example` to `/etc/nginx/sites-available/plexichat-client`. You edit the bracketed placeholders and you set `root /var/www/plexichat-client/dist`. You choose one deployment mode.

### Option A: Single-server mode (same origin)

You proxy both API and gateway on the same origin:

```nginx
server {
    listen 80;
    server_name chat.example.com;
    root /var/www/plexichat-client/dist;
    index index.html;

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable" always;
    }

    location ~* \.html$ {
        expires -1;
        add_header Cache-Control "no-store, no-cache, must-revalidate" always;
    }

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

    location ~ ^/app(/.*)?$ { try_files /app.html =404; }
    location ~ ^/suite(/.*)?$ { try_files /suite.html =404; }
    location ~ ^/settings(/.*)?$ { try_files /settings.html =404; }
    location / { try_files $uri $uri/ /index.html; }

    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
}
```

You use `/gateway`, not `/ws`. You can verify the path in `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`) and in `vite.config.js` (`server.proxy`).

### Option B: Multi-server mode (CORS)

You serve static files only and you let the API server handle CORS. You do not add CORS headers in this Nginx.

## Step 5: Enable the site

```bash
sudo ln -s /etc/nginx/sites-available/plexichat-client /etc/nginx/sites-enabled/
```

## Step 6: Test and reload

```bash
sudo nginx -t
sudo systemctl reload nginx
```

## Step 7: Enable HTTPS

You use Certbot:

```bash
sudo certbot certonly --webroot -w /var/www/plexichat-client/dist -d chat.example.com
```

You add an SSL block:

```nginx
server {
    listen 443 ssl http2;
    server_name chat.example.com;
    ssl_certificate /etc/letsencrypt/live/chat.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chat.example.com/privkey.pem;
}

server {
    listen 80;
    server_name chat.example.com;
    return 301 https://$host$request_uri;
}
```

You reload Nginx again after you add the SSL block.

## Health checks

You check backend health after you deploy:

| Check | URL | Source |
| --- | --- | --- |
| Basic | `GET /health` | `health` |
| Ready | `GET /api/v1/ready` | `plexichat/src/api/routes/health.py:40` |
| Capabilities | `GET /api/v1/capabilities` | `src/js/api/health.js` |

You expect `200` for healthy backends.

## Configuration

You edit `/usr/share/nginx/html/config.js`:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com',
  hideServerField: true,
  defaultTheme: 'ocean'
};
```

You mount it in Docker:

```
plexichat/docker/runtime/client-config.js:/usr/share/nginx/html/config.js:ro
```

You avoid rebuilding for config changes.

### Backend config keys

You set the server host with `server.host`. You do not use `api.host` (`plexichat/src/config_defaults.py:82`).

You set the prefix with `api_prefix`. You do not use `prefix` (`plexichat/src/config_defaults.py:142`). It defaults to `/api/v1`.

You set TLS with `tls`. You do not use `api.ssl` (`plexichat/src/config_defaults.py:661`).

You use `aiortc` for WebRTC. You do not default to `mediasoup` (`plexichat/src/config_defaults.py:429`).

## Rate limits

You plan for the real limits defined in `plexichat/src/config_defaults.py:299`:

| Scope | Limit | Window | Burst |
| --- | --- | --- | --- |
| Global | 25000 | 60 seconds | 5000 |
| Per user | 10000 | 60 seconds | — |
| Per user (burst) | 2500 | — | — |
| Per user | 300000 | 1 hour | — |
| Per user | 5000000 | 1 day | — |
| Per IP | 5000 | 60 seconds | — |
| Per IP (burst) | 1500 | — | — |

These limits are not `100`, `120`, or `60`. You handle `429` with `Retry-After`.

## Update the deployment

1. Download the new `dist.zip`.
2. Back up current files:
   ```bash
   sudo cp -r /var/www/plexichat-client /var/www/plexichat-client.backup
   ```
3. Extract the new version.
4. Reload Nginx.

## Troubleshoot

### 404 on refresh

You add an SPA fallback:

```nginx
location / { try_files $uri $uri/ /index.html; }
```

You also map `/app`, `/suite`, and `/settings` to their HTML files. You can verify the mappings in `nginx.conf.example` (Route mappings).

### API requests fail

You check the `/api/` proxy. You check backend CORS settings. You check the browser console for mixed-content or CSP errors.

### Gateway fails

You proxy `/gateway` with WebSocket headers. You set `proxy_http_version 1.1` and you set `Upgrade` and `Connection` headers:

```nginx
location /gateway {
    proxy_pass https://api.example.com/gateway;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

You test with `wss://chat.example.com/gateway`. You do not use `/ws`.

### Cache issues

You serve `/assets/` with `immutable`. You serve `*.html` with `no-store`. You bust the cache with the `?v=` hash query in `vite.config.js` (`hashFile`).

## Reference files

- You build with `plexichat-client/package.json:3` — version `1.0.0a158`.
- You bundle with `plexichat-client/vite.config.js` (`root: "src"`).
- You serve with `plexichat-client/nginx.conf.example` — reference Nginx config.
- You run the container with `plexichat-client/Dockerfile:29` — `nginx:stable-alpine`.
