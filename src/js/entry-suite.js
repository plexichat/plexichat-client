// PlexiSuite standalone shell entry (suite.html).
//
// The suite is a full-browser application shell; Plexichat (chat) is just the
// first app inside it. This entry bootstraps only what the suite needs: the
// API/session layer, UI globals, the suite launcher (all app homes and
// workspaces), the artifact editor adapters the launcher's create flows and
// workspaces depend on, and the shell chrome wiring (rail / top bar).

import './api';
import './ui';
import './suite/launcher';
import './plexiscribe';
import './plexiscript';
import './whiteboard';
import './suite/shell';
