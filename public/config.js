/**
 * Plexichat Web Client — Runtime Configuration
 * =============================================
 * Edit this file to configure the client for your deployment.
 * No rebuild is required — Nginx serves this file as-is from dist/config.js.
 *
 * For single-server deployments (most common):
 *   Set serverUrl and hideServerField: true.
 *
 * For multi-server / self-hosted deployments:
 *   Leave serverUrl empty and hideServerField: false so users can pick a server.
 *
 * Full option reference:
 *
 *   serverUrl        {string}  Pre-fill (and optionally lock) the API server URL.
 *                              Example: "https://api.plexichat.com"
 *                              Leave empty to let the user type their own address.
 *
 *   hideServerField  {boolean} When true, the server address input is hidden and
 *                              serverUrl is used silently.  Ideal for single-server
 *                              deployments where users should never see or change it.
 *                              Default: false
 *
 *   defaultTheme     {string}  Initial theme before the user picks one in settings.
 *                              Options: ocean | dark | midnight | forest | light | sunset | nord
 *                              Default: "ocean"
 */
window.PLEXICHAT_CONFIG = {
  serverUrl:       'https://api.plexichat.com',
  hideServerField: true,
  defaultTheme:    'ocean',
};
