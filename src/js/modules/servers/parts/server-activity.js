/**
 * Shared server-activity map for the server rail.
 *
 * This lives in its own leaf module on purpose. Three modules read the same
 * Map -- the rail renderer (server-list.js), the settings data layer
 * (server-settings-data.js) and the window-bridge rebinding
 * (server-unread-create.js) -- and they sit on an import cycle:
 * server-list.js imports server-channels-menus.js, which imports
 * server-unread-create.js, which imports server-list.js again. Declaring the
 * Map in server-list.js meant whichever side evaluated first read it while it
 * was still in its temporal dead zone and threw
 * "Cannot access 'serverActivity' before initialization". A dependency-free
 * module has no such cycle: it is fully evaluated before any importer's body
 * runs, so the binding is always initialized.
 */
export const serverActivity = new Map();
