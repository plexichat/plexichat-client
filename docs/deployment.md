# Deployment Guide -- Plexichat Client

This guide explains how to deploy the Plexichat client using pre-built artifacts from GitLab Releases.

## Quick Start

1. **Download** the latest release from [GitLab Releases](https://gitlab.plexichat.com/plexichat/plexichat-client/-/releases)
2. **Extract** the `dist.zip` archive to your Nginx document root
3. **Restart** Nginx
4. **Done!** Your client is live

## Prerequisites

- Nginx web server (any recent version)
- A publicly accessible domain name (optional, but recommended)
- The Plexichat API server accessible from clients (can be same domain via proxy, or different domain with CORS enabled)

## Step-by-Step Deployment

### 1. Download Release Artifacts

Visit the [GitLab Releases page](https://gitlab.plexichat.com/plexichat/plexichat-client/-/releases) and download the `dist.zip` archive for your desired version.

Example versions: `a.1.0-110`, `a.1.0-86`, etc.

### 2. Prepare Your Server

Create a directory for the client files:

```bash
sudo mkdir -p /var/www/plexichat-client
sudo chown www-data:www-data /var/www/plexichat-client
```

### 3. Extract Artifacts

```bash
cd /tmp
wget <release_download_url>/dist.zip  # or download manually
unzip dist.zip -d /var/www/plexichat-client
```

### 4. Configure Nginx

Create a new Nginx configuration file:

```bash
sudo nano /etc/nginx/sites-available/plexichat-client
```

**Single-Server Deployment** (API on same domain):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name chat.example.com;

    # Redirect HTTP to HTTPS in production
    # redirect to https;

    root /var/www/plexichat-client;
    index index.html;

    # Serve static files with long-term caching
    location ~\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        add_header ETag "";
    }

    # Proxy API requests to backend
    location /api/ {
        proxy_pass https://api.example.com/api/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Proxy WebSocket connections to server gateway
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

    # SPA fallback: serve index.html for all non-matched routes
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
}
```

**Multi-Server Deployment** (API on different domain with CORS):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name chat.example.com;

    root /var/www/plexichat-client;
    index index.html;

    # Serve static files with caching
    location ~\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
}
```

**Important**: Ensure the Plexichat API server has CORS configured to accept requests from your client domain:

```nginx
# On the API server, add to /api/ location:
add_header Access-Control-Allow-Origin "$http_origin" always;
add_header Access-Control-Allow-Credentials "true" always;
add_header Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS, PATCH" always;
add_header Access-Control-Allow-Headers "Content-Type, Authorization, X-Requested-With" always;
```

### 5. Enable the Site

```bash
sudo ln -s /etc/nginx/sites-available/plexichat-client /etc/nginx/sites-enabled/
```

### 6. Test and Reload Nginx

```bash
sudo nginx -t
sudo systemctl reload nginx
```

### 7. Enable HTTPS (Recommended)

Using Let's Encrypt with Certbot:

```bash
sudo certbot certonly --webroot -w /var/www/plexichat-client -d chat.example.com
```

Update your Nginx config:

```nginx
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name chat.example.com;

    ssl_certificate /etc/letsencrypt/live/chat.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chat.example.com/privkey.pem;
    
    # ... rest of config ...
}

# Redirect HTTP to HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name chat.example.com;
    return 301 https://$server_name$request_uri;
}
```

Reload Nginx:

```bash
sudo systemctl reload nginx
```

## Configuration

### Runtime Configuration

Plexichat Client reads its configuration dynamically at runtime from `/config.js` (defining `window.PLEXICHAT_CONFIG`). This completely removes the need to rebuild static files or Docker images to change settings.

To configure the client, edit the `/config.js` file served in the root directory:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com', // Pre-filled default server URL
  hideServerField: true,                  // Hide server address input for single-server setups
  defaultTheme: 'ocean'                   // Default visual theme
};
```

During Docker deployments, you can dynamically mount your configuration file (e.g. `./docker/runtime/client-config.js:/usr/share/nginx/html/config.js:ro`).

The client also:
- Caches and restores the active connected server URL in `localStorage.plexichat_server_url`.
- Detects backend API capability structures dynamically at runtime.

No additional Nginx headers or environment variables are needed.

## Updates

To update to a new version:

1. Download the new `dist.zip` from [Releases](https://gitlab.plexichat.com/plexichat/plexichat-client/-/releases)
2. Backup your current deployment:
   ```bash
   sudo cp -r /var/www/plexichat-client /var/www/plexichat-client.backup
   ```
3. Extract the new version:
   ```bash
   unzip dist.zip -d /var/www/plexichat-client
   ```
4. Restart Nginx:
   ```bash
   sudo systemctl reload nginx
   ```

## Troubleshooting

### 404 Errors on Refresh

Make sure your Nginx config includes the SPA fallback:

```nginx
location / {
    try_files $uri $uri/ /index.html;
}
```

### API Requests Failing

1. Check that the API proxy is configured correctly
2. Verify the API server has CORS enabled
3. Check browser console for CORS errors

### WebSocket Connection Failing

Ensure WebSocket proxying is configured. The Plexichat server exposes its WebSocket gateway at `/gateway`:

```nginx
location /gateway {
    proxy_pass https://api.example.com/gateway;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    # ... other headers ...
}
```