// Extracted verbatim from plexiscribe.js (lines 1394-1493)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

export function createHistoryUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const state = ctx.state;
  function restoreDocument(...a) { return ctx.restoreDocument(...a); }

  // ---- Revision history ----

  function openHistory() {
    if (!state.artifactId) {
      if (typeof window.showToast === "function") {
        window.showToast("No document is open.", "warning");
      }
      return;
    }
    if (
      typeof window.PlexiAPI === "undefined" ||
      typeof window.PlexiAPI.getArtifactOps !== "function"
    ) {
      if (typeof window.showToast === "function") {
        window.showToast("Revision history is unavailable.", "error");
      }
      return;
    }
    window.PlexiAPI.getArtifactOps(state.artifactId).then(function (res) {
      var ops = (res && (res.ops || (res.data && res.data.ops))) || [];
      renderHistoryPanel(ops);
    });
  }

  function renderHistoryPanel(ops) {
    closeHistory();
    var panel = document.createElement("div");
    panel.id = "plexiscribe-history-panel";
    panel.className = "plexiscribe-history-panel";
    var head = document.createElement("div");
    head.className = "plexiscribe-history-head";
    var title = document.createElement("h4");
    title.textContent = "Revision history";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.title = "Close";
    closeBtn.innerHTML = '<i class="ph ph-x"></i>';
    closeBtn.addEventListener("click", closeHistory);
    head.appendChild(title);
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var list = document.createElement("div");
    list.className = "plexiscribe-history-list";
    if (!ops.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscribe-history-empty";
      empty.textContent = "No saved revisions yet. Edits are recorded as you type.";
      list.appendChild(empty);
    } else {
      // Newest first.
      ops.slice().reverse().forEach(function (entry) {
        var row = document.createElement("div");
        row.className = "plexiscribe-history-row";
        var meta = document.createElement("div");
        meta.className = "plexiscribe-history-meta";
        var label = document.createElement("span");
        label.className = "plexiscribe-history-label";
        var when = entry.created_at ? formatTimestamp(String(entry.created_at)) : "";
        label.textContent = (entry.op_type || "edit") + (when ? " \u00b7 " + when : "");
        var actor = document.createElement("span");
        actor.className = "plexiscribe-history-actor";
        actor.textContent = entry.actor_id != null ? "by user " + entry.actor_id : "";
        meta.appendChild(label);
        meta.appendChild(actor);
        row.appendChild(meta);
        var op = entry.op || {};
        if (op.op_type === "replace_all" && typeof op.fullContent === "string") {
          var restoreBtn = document.createElement("button");
          restoreBtn.type = "button";
          restoreBtn.className = "btn btn-secondary btn-sm";
          restoreBtn.textContent = "Restore";
          restoreBtn.addEventListener("click", function () {
            restoreDocument(op.fullContent);
            if (typeof window.showToast === "function") {
              window.showToast("Revision restored", "success");
            }
          });
          row.appendChild(restoreBtn);
        }
        list.appendChild(row);
      });
    }
    panel.appendChild(list);
    var host = document.body;
    host.appendChild(panel);
  }

  function closeHistory() {
    var panel = document.getElementById("plexiscribe-history-panel");
    if (panel) panel.remove();
  }

  function formatTimestamp(value) {
    var num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return "";
    return new Date(num).toLocaleString();
  }


  return {
    openHistory,
    renderHistoryPanel,
    closeHistory,
    formatTimestamp,
  };
}
