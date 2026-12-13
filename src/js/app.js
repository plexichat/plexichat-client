/**
 * Plexichat Web Client - Main Application
 * Orchestrates all modules and handles initialization
 */

import { } from './suite/shared/navigation.js';

// Console easter egg / branding banner
console.log(
  "%c██████╗ ██╗     ███████╗██╗  ██╗██╗ ██████╗██╗  ██╗ █████╗ ████████╗\n" +
  "%c██╔══██╗██║     ██╔════╝╚██╗██╔╝██║██╔════╝██║  ██║██╔══██╗╚══██╔══╝\n" +
  "%c██████╔╝██║     █████╗   ╚███╔╝ ██║██║     ███████║███████║   ██║   \n" +
  "%c██╔═══╝ ██║     ██╔══╝   ██╔██╗ ██║██║     ██╔══██║██╔══██║   ██║   \n" +
  "%c██║     ███████╗███████╗██╔╝ ██╗██║╚██████╗██║  ██║██║  ██║   ██║   \n" +
  "%c╚═╝     ╚══════╝╚══════╝╚═╝  ╚═╝╚═╝ ╚═════╝╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝   \n" +
  "%c                                                                       \n" +
  "%c  Plexichat " + (window.PLEXICHAT_VERSION || window.PLEXICHAT_CONFIG?.version || "unknown") + "\n" +
  "%c  Website: https://plexichat.com                                        \n" +
  "%c  Git Repo: https://gitlab.plexichat.com                                \n" +
  "%c                                                              ",
  "color: #4ade80; font-size: 12px; font-weight: bold;",
  "color: #4ade80; font-size: 12px;",
  "color: #4ade80; font-size: 12px; font-weight: bold;",
  "color: #4ade80; font-size: 12px;",
  "color: #4ade80; font-size: 12px; font-weight: bold;",
  "color: #4ade80; font-size: 12px;",
  "color: #4ade80; font-size: 6px;",
  "color: #ffffff; font-size: 14px; font-weight: bold;",
  "color: #8b8b8b; font-size: 11px;",
  "color: #8b8b8b; font-size: 11px;",
  "color: #4ade80; font-size: 6px;"
);

// Read the early Suite deep-link snapshot only while it is still valid. The
// launcher marks it consumed after its first route decision so delayed chat
// bootstrap cannot resurrect a route the user has already changed or closed.

// The split keeps the boot order in one place: importing these modules is what
// runs the window.* registrations and the status-polling hooks they own.
import './app/bootstrap.js';
import './app/init.js';
import './app/connection.js';
import './app/lifecycle.js';
import './app/user-panel.js';
import './app/composer-poll.js';
import './app/attachments.js';
import { setupComposerListeners } from './app/listeners-composer.js';
import { installComposerLimit } from './app/composer-limit.js';
import { setupShellListeners } from './app/listeners-shell.js';

export function setupEventListeners() {
  // M2: this runs document-level addEventListener (global keyboard
  // shortcuts); re-running it after a reconnect/resume doubled every
  // handler, so shortcuts fired N times. Bind once per page load.
  if (window.__plexiAppListenersBound) return;
  window.__plexiAppListenersBound = true;
  console.log("Setting up event listeners...");

  setupComposerListeners();
  installComposerLimit();
  setupShellListeners();
}
