/**
 * Plexichat Web Client — Runtime Configuration
 * =============================================
 * Edit this file to configure the client for your deployment, OR let the
 * server inject one at request time via Plexichat's static_client feature
 * (config.yaml -> static_client.config_injection.content). The injected
 * version takes precedence when present.
 *
 * For single-server deployments (most common):
 *   Set serverUrl to your API base URL and hideServerField: true so users
 *   cannot accidentally point the client at a different server.
 *
 * For multi-server / self-hosted deployments:
 *   Leave serverUrl empty and hideServerField: false so users can pick.
 *
 * Fields:
 *
 *   serverUrl        {string}  Pre-fill (and optionally lock) the API
 *                              server URL. Example: "https://api.plexichat.com"
 *                              Empty means same-origin / user-supplied.
 *
 *   hideServerField  {boolean} When true, the server address input is
 *                              hidden and serverUrl is used silently.
 *                              Ideal for single-server deployments.
 *                              Default: false
 *
 *   defaultTheme     {string}  Initial theme before the user picks one in
 *                              settings. ocean|dark|midnight|forest|light|sunset|nord
 *                              Default: "ocean"
 *
 *   version          {string}  Build version (overwritten at injection time).
 */
window.PLEXICHAT_CONFIG = {
  serverUrl: "",
  hideServerField: false,
  defaultTheme: "ocean",
  version: "1.0.0a141"
};
