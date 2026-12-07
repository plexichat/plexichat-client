// PlexiSuite standalone shell entry (suite.html).
//
// The suite is a full-browser application shell; Plexichat (chat) is just the
// first app inside it. This entry bootstraps only what the suite needs: the
// API/session layer, UI globals, the suite launcher (all app homes and
// workspaces), the artifact editor adapters the launcher's create flows and
// workspaces depend on, and the shell chrome wiring (rail / top bar).

import './api';
import './ui';
// The standalone Suite shell mounts artifact workspaces synchronously, so it
// keeps the panel view eager; the chat shell loads it on demand instead.
import './artifact-panel';
import './suite/launcher';
// The editor adapters install their globals synchronously so deep links
// and launcher create flows keep working while the modules load on demand.
import './lazy-editors';
import './suite/shell';
