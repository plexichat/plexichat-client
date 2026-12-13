/**
 * Write the user-panel status label.
 *
 * #status-display can carry a user-set custom status (arbitrary text plus an
 * optional emoji) and `.user-info .status` is a single ellipsised line in the
 * narrow channel sidebar, so the rendered label can be truncated. Mirror the
 * full label into `title` -- the same treatment the username beside it already
 * gets -- so the truncated text stays recoverable on hover. Every writer goes
 * through here so text and title cannot drift apart.
 */
export function setUserPanelStatus(text) {
    if (typeof document === "undefined") return;
    const status = document.getElementById("status-display");
    if (!status) return;
    const label = text == null ? "" : String(text);
    status.textContent = label;
    status.title = label;
}
