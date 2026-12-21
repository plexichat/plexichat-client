/**
 * Plexichat Artifacts Pane
 *
 * Renders a right-side drawer that lists the artifacts (voice calls,
 * whiteboards, uploads, files, transcripts) for the current conversation /
 * channel / server scope. Provides type filters, free-text search, capability
 * notices, and rich artifact cards. Also exposes helpers used by the message
 * renderer to show inline artifact cards in chat history.
 */

import { filterByText } from "./suite/shared/search.js";
import { placeMenuInViewport } from "./ui/menu-viewport-clamp.js";
import { resolveArtifactCanDelete } from "./api/artifacts.js";
// Config data loading: the capabilities GET opts out of the API response cache
// (useCache=false), so every pane open/refresh reissues the identical
// authenticated request. Coalesce replay through a bounded, credential-scoped
// short-TTL memo; the fail-closed capability gates still run on the result.
import { fetchScopedConfig, configCacheKey } from "./api/config-dedup.js";
import { credentialFingerprint } from "./api/request-dedup.js";
// Statically imported so a clobbered `window.escapeHtml` bridge cannot turn
// server-controlled artifact titles/summaries/metadata into live HTML. Every
// artifact field reaches an `innerHTML` template through this escaper.
import { escapeHtml as escapeHtmlText } from "./ui/sanitize.js";
import { registerHistoryDismiss, unregisterHistoryDismiss } from "./ui/history-dismiss.js";

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

var ArtifactsPane = (function () {
  "use strict";

  const TYPE_ORDER = [
    "voice_call",
    "transcript",
    "whiteboard",
    "plexiscribe",
    "plexiscript",
    "sum",
    "stash",
    "upload",
    "file",
    "future",
  ];

  const TYPE_META = {
    voice_call: { label: "Voice", icon: "ph-phone-call", plural: "Voice Calls" },
    transcript: { label: "Transcript", icon: "ph-text-align-left", plural: "Transcripts" },
    whiteboard: { label: "Whiteboard", icon: "ph-chalkboard", plural: "Whiteboards" },
    plexiscribe: { label: "Plexiscribe", icon: "ph-file-text", plural: "Plexiscribe Docs" },
    plexiscript: { label: "Plexiscript", icon: "ph-code-block", plural: "Plexiscript Files" },
    sum: { label: "Plexisum", icon: "ph-table", plural: "Plexisum Workbooks" },
    stash: { label: "Plexistash", icon: "ph-archive", plural: "Plexistash Items" },
    upload: { label: "Upload", icon: "ph-upload-simple", plural: "Uploads" },
    file: { label: "File", icon: "ph-file", plural: "Files" },
    future: { label: "Other", icon: "ph-cube", plural: "Other" },
  };

  const ALL_TYPE = "all";

  const SORT_OPTIONS = [
    { value: "created_at:desc", label: "Newest", sort_by: "created_at", sort_order: "desc" },
    { value: "created_at:asc", label: "Oldest", sort_by: "created_at", sort_order: "asc" },
    { value: "type:asc", label: "Type", sort_by: "type", sort_order: "asc" },
    { value: "duration:desc", label: "Duration", sort_by: "duration", sort_order: "desc" },
  ];

  // Mutable UI state for the pane. The type grid (All default) + sort dropdown
  // are the only filter systems; "Recorded only" / "Has transcript" checkboxes
  // were removed as duplicates of the Voice/Transcript type categories.
  const uiState = {
    type: ALL_TYPE,
    search: "",
    sort: "created_at:desc",
    artifacts: [],
    capabilities: null,
    loaded: false,
    loading: false,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function formatTs(ts) {
    if (typeof window.formatTimestamp === "function") {
      try {
        return window.formatTimestamp(ts);
      } catch {
        /* fall through */
      }
    }
    if (!ts) return "";
    const d = new Date(ts);
    return isNaN(d.getTime()) ? "" : d.toLocaleString();
  }

  function getScope() {
    const channel = window.AppState?.currentChannel;
    const server = window.AppState?.currentServer;
    const serverId = server?.id || channel?.server_id;
    const channelType = channel?.channel_type;
    const isDM =
      channelType === "dm" ||
      channelType === "group_dm" ||
      channelType === "notes" ||
      !serverId ||
      String(serverId) === "0";
    if (isDM && channel) {
      return { conversation_id: channel.id };
    }
    const scope = {};
    if (serverId) scope.server_id = serverId;
    if (channel) scope.channel_id = channel.id;
    return scope;
  }

  function isOpen() {
    const pane = $("artifacts-pane");
    return !!pane && !pane.classList.contains("hidden");
  }

  function currentCanCreate() {
    // The backend enforces RBAC; we only hide the composer affordance in DM
    // contexts where the caller cannot be a server member. In server channels
    // the backend will reject with 403 and we surface a toast.
    const channel = window.AppState?.currentChannel;
    if (!channel) return false;
    const channelType = channel.channel_type;
    if (channelType === "notes") return false;
    return true;
  }

  // ---- Capability notices -------------------------------------------------

  function capabilityNoticeText(feature) {
    const caps = uiState.capabilities;
    if (!caps || !caps[feature]) return null;
    const info = caps[feature];
    if (info.state === "available") return null;
    const msg = info.message || "";
    return msg || feature + " is unavailable";
  }

  function renderCapabilityNotices(container) {
    if (!container) return;
    const notices = [];
    const artifactsMsg = capabilityNoticeText("artifacts");
    if (artifactsMsg) {
      notices.push({ kind: "error", text: artifactsMsg });
    }
    const whiteboardMsg = capabilityNoticeText("artifacts_whiteboard");
    if (whiteboardMsg) {
      notices.push({ kind: "warn", text: whiteboardMsg });
    }
    const transcriptionMsg = capabilityNoticeText("voice_transcription");
    if (transcriptionMsg) {
      notices.push({ kind: "warn", text: transcriptionMsg });
    }
    if (notices.length === 0) {
      container.innerHTML = "";
      container.classList.add("hidden");
      return;
    }
    container.classList.remove("hidden");
    container.innerHTML = notices
      .map(
        (n) =>
          `<div class="capability-notice capability-${n.kind}"><i class="ph ph-warning-circle"></i><span>${escapeHtmlText(n.text)}</span></div>`,
      )
      .join("");
  }

  // ---- Card meta ----------------------------------------------------------

  function durationLabel(seconds) {
    if (seconds === undefined || seconds === null || isNaN(seconds)) return "";
    const s = Math.max(0, Math.round(Number(seconds)));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m === 0) return rem + "s";
    return m + "m " + (rem < 10 ? "0" + rem : rem) + "s";
  }

  function fileSizeLabel(bytes) {
    if (bytes === undefined || bytes === null || isNaN(bytes)) return "";
    const b = Number(bytes);
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
    return (b / (1024 * 1024)).toFixed(1) + " MB";
  }

  function typeMeta(type) {
    // SECURITY: `type` is server-controlled (`artifact.artifact_type` /
    // `message.artifact_type`). A bare lookup also sees inherited properties:
    // `__proto__`, `constructor`, `toString`, or any key a prototype-pollution
    // gadget planted on Object.prototype resolve to an arbitrary object/value.
    // That object's `.icon` is interpolated RAW into several `innerHTML`
    // templates below (cards, group headers, the detail modal, inline message
    // cards), so a polluted `{ icon: 'x"><img onerror=…>' }` becomes live
    // markup. Restrict the lookup to own keys and degrade unknown types to the
    // inert "Other" metadata, fail-closed.
    return Object.prototype.hasOwnProperty.call(TYPE_META, type)
      ? TYPE_META[type]
      : TYPE_META.future;
  }

  function artifactCardMeta(artifact) {
    const meta = [];
    const type = artifact.artifact_type;
    if (type === "voice_call" || type === "transcript") {
      const payload = artifact.payload || {};
      const duration =
        payload.duration_seconds !== undefined
          ? payload.duration_seconds
          : undefined;
      if (duration !== undefined && duration !== null) {
        meta.push({ icon: "ph-timer", text: durationLabel(duration) });
      }
      if (artifact.recorded) {
        meta.push({ icon: "ph-record", text: "Recorded", badge: "recorded" });
      }
      if (artifact.has_transcript) {
        meta.push({
          icon: "ph-text-align-left",
          text: "Transcript",
          badge: "transcript",
        });
      }
    } else if (type === "whiteboard") {
      const payload = artifact.payload || {};
      const count = payload.participant_count || payload.participants?.length;
      if (count !== undefined && count !== null) {
        meta.push({ icon: "ph-users", text: count + " participants" });
      }
      if (artifact.status === "live") {
        meta.push({ icon: "ph-broadcast", text: "Live", badge: "live" });
      }
    } else if (type === "plexiscribe") {
      const payload = artifact.payload || {};
      let doc = payload.document;
      if (typeof doc === 'string') { try { doc = JSON.parse(doc); } catch { doc = null; } }
      const wc = doc?.metadata?.word_count || 0;
      if (wc) meta.push({ icon: "ph-text-t", text: wc + " words" });
      if (artifact.status === "live") meta.push({ icon: "ph-broadcast", text: "Live", badge: "live" });
    } else if (type === "plexiscript") {
      const payload = artifact.payload || {};
      const lang = payload.language || "text";
      meta.push({ icon: "ph-code", text: lang });
      const content = payload.content || "";
      const lines = content.split("\n").length;
      if (lines > 1) meta.push({ icon: "ph-list-numbers", text: lines + " lines" });
    } else if (type === "upload" || type === "file") {
      const payload = artifact.payload || {};
      if (payload.content_type) {
        meta.push({ icon: "ph-file-text", text: payload.content_type });
      } else if (payload.filename) {
        const ext = String(payload.filename).split(".").pop();
        if (ext && ext !== payload.filename) {
          meta.push({ icon: "ph-file", text: ext.toUpperCase() + " file" });
        }
      }
      if (payload.size !== undefined && payload.size !== null) {
        meta.push({ icon: "ph-database", text: fileSizeLabel(payload.size) });
      }
    }
    return meta;
  }

  function buildCard(artifact) {
    const meta = typeMeta(artifact.artifact_type);
    const metaItems = artifactCardMeta(artifact);
    const metaHtml = metaItems
      .map((m) => {
        const badgeClass = m.badge ? ` artifact-badge artifact-badge-${m.badge}` : "";
        return `<span class="artifact-meta-item${badgeClass}"><i class="ph ${m.icon}"></i>${escapeHtmlText(m.text)}</span>`;
      })
      .join("");

    const summary = artifact.summary
      ? `<div class="artifact-card-summary">${escapeHtmlText(artifact.summary)}</div>`
      : "";

    const authorName =
      artifact.author_username ||
      (artifact.author_id ? String(artifact.author_id) : "Unknown");

    const el = document.createElement("button");
    el.type = "button";
    el.className = "artifact-card artifact-type-" + escapeHtmlText(artifact.artifact_type);
    el.dataset.artifactId = String(artifact.id);
    el.setAttribute(
      "aria-label",
      `${meta.label} artifact: ${artifact.title}`,
    );
    el.innerHTML = `
      <div class="artifact-card-icon"><i class="ph ${escapeHtmlText(meta.icon)}"></i></div>
      <div class="artifact-card-body">
        <div class="artifact-card-title">${escapeHtmlText(artifact.title)}</div>
        ${summary}
        <div class="artifact-card-meta">${metaHtml}</div>
        <div class="artifact-card-footer">
          <span class="artifact-card-author">${escapeHtmlText(authorName)}</span>
          <span class="artifact-card-time">${escapeHtmlText(formatTs(artifact.created_at))}</span>
        </div>
      </div>
    `;
    el.addEventListener("click", () => openArtifact(artifact));
    return el;
  }

  // ---- Filtering / sorting ------------------------------------------------

  function passesFilters(artifact) {
    if (uiState.type !== ALL_TYPE && artifact.artifact_type !== uiState.type) {
      return false;
    }
    if (uiState.search) {
      const matches = filterByText([artifact], uiState.search, (a) =>
        ((a.title || "") + " " + (a.summary || "") + " " + (a.payload?.filename || ""))
      );
      if (matches.length === 0) return false;
    }
    return true;
  }

  function getDuration(artifact) {
    const payload = artifact.payload || {};
    const call = payload.call || payload.voice_call || {};
    let d = call.duration_seconds;
    if (d === undefined || d === null) d = payload.duration_seconds;
    return typeof d === "number" ? d : 0;
  }

  function sortArtifacts(list) {
    const sort = SORT_OPTIONS.find((s) => s.value === uiState.sort) || SORT_OPTIONS[0];
    const copy = list.slice();
    if (uiState.sort === "type:asc") {
      copy.sort((a, b) => {
        const ia = TYPE_ORDER.indexOf(a.artifact_type);
        const ib = TYPE_ORDER.indexOf(b.artifact_type);
        const da = ia === -1 ? 99 : ia;
        const db = ib === -1 ? 99 : ib;
        if (da !== db) return da - db;
        return (b.created_at || 0) - (a.created_at || 0);
      });
    } else if (uiState.sort === "duration:desc") {
      copy.sort((a, b) => getDuration(b) - getDuration(a));
    } else {
      copy.sort((a, b) => {
        const diff = (b.created_at || 0) - (a.created_at || 0);
        return sort.sort_order === "asc" ? -diff : diff;
      });
    }
    return copy;
  }

  function groupByType(list) {
    const groups = new Map();
    TYPE_ORDER.forEach((t) => groups.set(t, []));
    list.forEach((a) => {
      const key = groups.has(a.artifact_type) ? a.artifact_type : "future";
      groups.get(key).push(a);
    });
    return groups;
  }

  // ---- List-landing focus retention ---------------------------------------
  // renderList rebuilds every card node, and loadArtifacts wipes the list
  // with its loading text before re-rendering. Either landing detaches a
  // card the user Tabbed onto during the debounce/flight window and dumps
  // focus on <body>. Capture the card's artifact id before the rebuild,
  // park focus on #artifacts-search (the field that owns the list) while
  // the rows are gone, and restore it onto the fresh card for the same
  // artifact at landing. Focus outside the list is never captured, and an
  // async landing never steals focus the user moved to a live control
  // during the flight: it only restores/parks while focus is still on
  // <body> or still parked on the search field. Synchronous renderList
  // landings (the 150 ms debounced search) run to completion, so the
  // captured card is still the focused one when they land.
  function captureListCardFocus(listEl) {
    const active = document.activeElement;
    if (!listEl || !active || active === document.body
      || typeof listEl.contains !== "function" || !listEl.contains(active)) {
      return null;
    }
    const card = typeof active.closest === "function"
      ? active.closest("[data-artifact-id]")
      : null;
    if (!card || !listEl.contains(card)) return null;
    const artifactId = String(card.dataset?.artifactId ?? "");
    if (!artifactId) return null;
    return { artifactId, wasCard: active === card };
  }

  function landListCardFocus(listEl, captured, { asyncLanding = false } = {}) {
    if (!listEl || !captured) return;
    const searchEl = $("artifacts-search");
    if (asyncLanding && document.activeElement !== document.body
      && document.activeElement !== searchEl) {
      return;
    }
    let fresh;
    try {
      const escaped = window.CSS && typeof window.CSS.escape === "function"
        ? window.CSS.escape(captured.artifactId)
        : captured.artifactId;
      fresh = listEl.querySelector(
        `.artifact-card[data-artifact-id="${escaped}"]`,
      );
    } catch {
      fresh = null;
    }
    const target = fresh
      ? (captured.wasCard
        ? fresh
        : fresh.querySelector("button, input, select, textarea, [href], [tabindex]")
          || fresh)
      : null;
    if (target && typeof target.focus === "function") {
      target.focus();
      return;
    }
    // No fresh card for the captured artifact (no-match / error landing):
    // park on the search field that owns the list, never <body>.
    if (searchEl && typeof searchEl.focus === "function") searchEl.focus();
  }

  // Called with no argument for synchronous landings (debounced search,
  // type/sort/clear re-renders): the focused card is captured at entry.
  // loadArtifacts passes the focus it captured before its loading wipe
  // (null included), marking the landing async so it cannot steal focus
  // moved during the flight.
  function renderList(capturedFocus) {
    const listEl = $("artifacts-list");
    if (!listEl) return;
    const asyncLanding = capturedFocus !== undefined;
    const focusBeforeLanding = asyncLanding
      ? capturedFocus
      : captureListCardFocus(listEl);
    const filtered = uiState.artifacts.filter(passesFilters);
    const sorted = sortArtifacts(filtered);

    if (sorted.length === 0) {
      const isFiltered = uiState.type !== ALL_TYPE || uiState.search;
      listEl.innerHTML = `<div class="artifacts-empty">${
        isFiltered
          ? "No artifacts match your filters."
          : "No artifacts in this conversation yet."
      }</div>`;
      landListCardFocus(listEl, focusBeforeLanding, { asyncLanding });
      return;
    }

    const groups = groupByType(sorted);
    const fragment = document.createDocumentFragment();
    groups.forEach((items, type) => {
      if (items.length === 0) return;
      const meta = typeMeta(type);
      const section = document.createElement("div");
      section.className = "artifact-group";
      section.innerHTML = `<div class="artifact-group-header"><i class="ph ${escapeHtmlText(meta.icon)}"></i>${escapeHtmlText(meta.plural)}<span class="artifact-group-count">${items.length}</span></div>`;
      const grid = document.createElement("div");
      grid.className = "artifact-cards";
      items.forEach((a) => grid.appendChild(buildCard(a)));
      section.appendChild(grid);
      fragment.appendChild(section);
    });
    listEl.innerHTML = "";
    listEl.appendChild(fragment);
    landListCardFocus(listEl, focusBeforeLanding, { asyncLanding });
  }

  // ---- Data loading -------------------------------------------------------

  // Scope the config memo to the API origin AND the active identity. The raw
  // bearer never enters the key: it is reduced to the same one-way fingerprint
  // the rest of the API dedup layer uses, combined with the signed-in user id
  // so a cookie-auth account switch cannot serve another user's capabilities.
  function capabilitiesScope() {
    const api = window.PlexiAPI || {};
    const baseUrl = String(api.baseUrl || window.PLEXICHAT_API_URL || "");
    const identity = `${api.getToken?.() || ""}|${window.AppState?.currentUser?.id || ""}`;
    return configCacheKey(baseUrl, credentialFingerprint(identity));
  }

  async function loadCapabilities() {
    try {
      const result = await fetchScopedConfig({
        scope: capabilitiesScope(),
        load: () => window.PlexiAPI.request(
          "GET",
          "/capabilities/artifacts",
          null,
          false,
        ),
      });
      if (result && !result.error) {
        uiState.capabilities = result;
      }
    } catch {
      /* capability checks are best-effort */
    }
    renderCapabilityNotices($("artifacts-capability-notice"));
  }

  async function loadArtifacts() {
    if (uiState.loading) return;
    uiState.loading = true;
    const listEl = $("artifacts-list");
    // Capture before the loading wipe detaches the focused card, and park
    // on the search field while the rows are gone. Success landings
    // restore through renderList(captured); error landings stay parked.
    const focusBeforeLanding = captureListCardFocus(listEl);
    if (focusBeforeLanding) {
      const searchEl = $("artifacts-search");
      if (searchEl && typeof searchEl.focus === "function") searchEl.focus();
    }
    if (listEl) listEl.innerHTML = '<div class="artifacts-empty">Loading artifacts…</div>';
    const scope = getScope();
    const sort = SORT_OPTIONS.find((s) => s.value === uiState.sort) || SORT_OPTIONS[0];
    const filters = Object.assign({}, scope, {
      sort_by: sort.sort_by,
      sort_order: sort.sort_order,
      limit: 100,
      offset: 0,
    });
    try {
      const result = await window.PlexiAPI.getArtifacts(filters);
      if (result && result.error) {
        if (listEl) {
          listEl.innerHTML = `<div class="artifacts-empty artifacts-load-error">Failed to load: ${escapeHtmlText(result.error.message || "error")}</div>`;
          mountLoadRetry(listEl);
        }
        uiState.loading = false;
        landListCardFocus(listEl, focusBeforeLanding, { asyncLanding: true });
        return;
      }
      const items = (result && result.items) || [];
      uiState.artifacts = items.map((a) =>
        Object.assign({}, a, { author_username: a.author_username || (a.author && a.author.username) }),
      );
      uiState.loaded = true;
      renderList(focusBeforeLanding);
    } catch {
      if (listEl) {
        listEl.innerHTML = '<div class="artifacts-empty artifacts-load-error">Failed to load artifacts.</div>';
        mountLoadRetry(listEl);
      }
      landListCardFocus(listEl, focusBeforeLanding, { asyncLanding: true });
    } finally {
      uiState.loading = false;
    }
  }

  // A failed list load is not the quiet empty panel: offer an in-place retry
  // instead of making the reader close and reopen the pane (losing their
  // filters and place) to recover from a transient error. loadArtifacts()
  // paints "Loading artifacts…" synchronously on activation, which detaches
  // this control, so a queued second click cannot start a duplicate fetch.
  // A repeated failure leaves focus on the fresh Retry; a success hands it to
  // the search field that owns the list, and never steals it from a control
  // the reader moved to while the retry was in flight.
  function mountLoadRetry(listEl) {
    if (!listEl) return;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn-secondary artifacts-load-retry";
    retry.setAttribute("aria-label", "Retry loading artifacts");
    retry.textContent = "Retry";
    retry.addEventListener("click", async () => {
      if (retry.disabled || uiState.loading) return;
      retry.disabled = true;
      retry.setAttribute("aria-busy", "true");
      await loadArtifacts();
      const active = document.activeElement;
      const again = listEl.querySelector(".artifacts-load-retry");
      if (again) {
        if (active === document.body || active === retry) again.focus();
        return;
      }
      const searchEl = $("artifacts-search");
      if (searchEl && (active === document.body || active === retry)) {
        searchEl.focus();
      }
    });
    listEl.appendChild(retry);
  }

  function refresh() {
    uiState.loaded = false;
    uiState.artifacts = [];
    return Promise.all([loadCapabilities(), loadArtifacts()]);
  }

  // ---- Actions ------------------------------------------------------------

  function openArtifact(artifact) {
    const type = artifact.artifact_type;
    if (type === "voice_call" || type === "transcript") {
      focusInlineMessage(artifact.id);
      return;
    }
    // Editor-backed types are owned by their Suite apps. Opening the floating
    // editor windows here used to mount full document editors over the chat;
    // deep-link to the Suite workspace instead so chat stays chrome-free.
    const suiteApp = suiteAppForType(type);
    if (suiteApp && artifact.id != null) {
      openArtifactInSuite(suiteApp.id, artifact.id);
      return;
    }
    openDetailModal(artifact);
  }

  function focusInlineMessage(artifactId) {
    const messagesList = $("messages-list");
    if (!messagesList) return;
    const el = messagesList.querySelector(
      `[data-artifact-id="${window.CSS && window.CSS.escape ? window.CSS.escape(String(artifactId)) : String(artifactId)}"]`,
    );
    if (!el) {
      if (typeof window.showToast === "function") {
        window.showToast("That artifact is not in the visible transcript.", "info");
      }
      return;
    }
    // A CSS @media rule cannot override a JS scroll behavior option. Use an
    // instant jump for reduced-motion users; everyone else keeps the smooth one.
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    el.scrollIntoView({ behavior, block: "center" });
    el.classList.add("artifact-message-highlight");
    setTimeout(() => el.classList.remove("artifact-message-highlight"), 2000);
  }

  // L48: the Escape listener for the artifact detail modal used to be
  // registered on every open and removed only when Escape fired; closing via
  // the X button, overlay, or delete left a document-level listener behind
  // per open, accumulating handlers that later fired closeModal on unrelated
  // pages. Bind exactly one idempotent handler that acts only while this
  // modal is actually visible.
  let _artifactDetailEscapeBound = false;
  function ensureDetailModalEscapeHandler() {
    if (_artifactDetailEscapeBound) return;
    _artifactDetailEscapeBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const open = $("artifact-detail-modal");
      if (!open || open.classList.contains("hidden")) return;
      if (typeof window.closeModal === "function") {
        window.closeModal("artifact-detail-modal");
      }
    });
  }

  function openDetailModal(artifact) {
    const modal = $("artifact-detail-modal");
    if (!modal) return;
    const meta = artifactCardMeta(artifact);
    const metaHtml = meta
      .map(
        (m) =>
          `<span class="artifact-meta-item"><i class="ph ${m.icon}"></i>${escapeHtmlText(m.text)}</span>`,
      )
      .join("");
    const body = modal.querySelector("#artifact-detail-body");
    if (body) {
      body.innerHTML = `
        <div class="artifact-detail-head">
          <div class="artifact-detail-icon"><i class="ph ${escapeHtmlText(typeMeta(artifact.artifact_type).icon)}"></i></div>
          <div>
            <div class="artifact-detail-title">${escapeHtmlText(artifact.title)}</div>
            <div class="artifact-detail-type">${escapeHtmlText(typeMeta(artifact.artifact_type).label)}</div>
          </div>
        </div>
        ${artifact.summary ? `<p class="artifact-detail-summary">${escapeHtmlText(artifact.summary)}</p>` : ""}
        <div class="artifact-detail-meta">${metaHtml}</div>
        <div class="artifact-detail-fields">
          <div><span>Author</span>${escapeHtmlText(artifact.author_username || String(artifact.author_id || "Unknown"))}</div>
          <div><span>Created</span>${escapeHtmlText(formatTs(artifact.created_at))}</div>
          <div><span>Status</span>${escapeHtmlText(artifact.status || "—")}</div>
        </div>
      `;
    }

    const deleteBtn = modal.querySelector("#artifact-detail-delete");
    if (deleteBtn) {
      // M42: the delete affordance must reflect real permission. The gate
      // lives in api/artifacts.js resolveArtifactCanDelete (server's
      // authoritative my_permissions.can_delete when present, otherwise a
      // strict String() author match; can_edit never implies delete). The
      // previous `|| currentUser.id` right operand made canDelete true for
      // every logged-in user.
      const canDelete = resolveArtifactCanDelete(
        artifact,
        window.AppState?.currentUser,
      );
      deleteBtn.classList.toggle("hidden", !canDelete);
      deleteBtn.onclick = async () => {
        const res = await window.PlexiAPI.deleteArtifact(artifact.id);
        if (res && res.error) {
          if (typeof window.showToast === "function") {
            window.showToast("Could not delete: " + (res.error.message || "forbidden"), "error");
          }
          return;
        }
        if (typeof window.showToast === "function") {
          window.showToast("Artifact deleted.", "success");
        }
        if (typeof window.closeModal === "function") window.closeModal("artifact-detail-modal");
        refresh();
      };
    }
    if (typeof window.openModal === "function") window.openModal("artifact-detail-modal");
    ensureDetailModalEscapeHandler();
  }

  // The pane is a fixed overlay on mobile with the same open/close shape as
  // the thread drawer / threads pane (features/thread.js), but it never
  // registered with the shared history-dismiss guard: with the pane open,
  // browser/Android Back replayed the channel entry underneath instead of
  // closing the pane. Every reveal path now goes through
  // revealArtifactsPane(), which arms the guard, and every close path goes
  // through closeArtifactsPane(), which unregisters and hands focus back to
  // the opener captured on open -- the same pattern the thread pane uses.
  let paneOpener = null;

  function rememberPaneOpener(pane) {
    const element = document.activeElement;
    // Never hand focus back to a control inside the pane being hidden, nor
    // to <body> when nothing in particular opened it.
    if (!element || element === document.body || element.nodeType !== 1) return null;
    if (pane && pane.contains(element)) return null;
    return element;
  }

  function restorePaneOpener(element) {
    if (element && typeof element.focus === "function" && document.contains(element)) {
      element.focus();
    }
  }

  function closeArtifactsPane(pane) {
    if (!pane) return;
    pane.classList.add("hidden");
    unregisterHistoryDismiss("artifacts-pane");
    const opener = paneOpener;
    paneOpener = null;
    restorePaneOpener(opener);
    syncToggleLabel();
  }

  function revealArtifactsPane({ focusClose = false, refreshPane = false } = {}) {
    const pane = $("artifacts-pane");
    if (!pane) return null;
    const wasHidden = pane.classList.contains("hidden");
    if (wasHidden) {
      paneOpener = rememberPaneOpener(pane);
      pane.classList.remove("hidden");
    }
    // Arm (or re-arm) the Back guard on every reveal: registering over an
    // already-registered pane is a no-op for the marker, while a pane
    // revealed by a path that bypassed togglePane (whiteboard.js) still
    // gets its guard. Back invokes closeArtifactsPane, which unregisters
    // (already cleared by the guard) and restores the opener.
    registerHistoryDismiss("artifacts-pane", () => closeArtifactsPane(pane));
    if (wasHidden && refreshPane) refresh();
    if (wasHidden && focusClose) {
      // The chat-header toggle sits outside this right-side drawer in DOM
      // order. Leaving focus on it stranded keyboard users with no way into
      // the drawer's filters/search and no quick way to dismiss it. Land
      // focus on the drawer's explicit close control on open so the drawer is
      // immediately navigable and dismissible from the keyboard.
      const closeBtn = $("artifacts-close-btn") ||
        pane.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (closeBtn && typeof closeBtn.focus === "function") closeBtn.focus();
    }
    syncToggleLabel();
    return pane;
  }

  function togglePane() {
    const pane = $("artifacts-pane");
    if (!pane) return;
    if (pane.classList.contains("hidden")) {
      revealArtifactsPane({ focusClose: true, refreshPane: true });
    } else {
      closeArtifactsPane(pane);
    }
  }

  // Genuine open (the old alias pointed at togglePane, so openPane() on an
  // already-open pane closed it). Idempotent: reveal only focuses/refreshes
  // on the hidden->visible transition, so repeat calls neither steal focus
  // nor push a second history marker.
  function openPane() {
    revealArtifactsPane({ focusClose: true, refreshPane: true });
  }

  function closePane() {
    closeArtifactsPane($("artifacts-pane"));
  }

  /**
   * Keep the chat-header toggle in sync with the pane state. The pane's own
   * close button (#artifacts-close-btn) stays the single explicit close
   * control; the header button is a toggle whose label always reflects what
   * clicking it will do ("Show artifacts" / "Hide artifacts").
   */
  function syncToggleLabel() {
    const btn = $("artifacts-toggle-btn");
    if (!btn) return;
    const open = isOpen();
    const label = open ? "Hide artifacts" : "Show artifacts";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.classList.toggle("active", open);
  }

  function whiteboardAvailableFromCaps() {
    const caps = uiState.capabilities;
    if (!caps || !caps.artifacts_whiteboard) return true;
    return caps.artifacts_whiteboard.state === "available";
  }

  // Cleanup for the currently open create menu, so re-opening never leaves a
  // stale document-level keydown listener behind.
  let activeCreateMenuCleanup = null;

  function openCreateMenu(anchorBtn) {
    if (!currentCanCreate()) {
      if (typeof window.showToast === "function") {
        window.showToast("You cannot create artifacts in this context.", "info");
      }
      return;
    }
    const existing = document.getElementById("artifacts-create-menu");
    if (existing) {
      // Re-clicking the trigger is a toggle: tear down the old menu AND its
      // document-level listeners before returning, so no stale keydown handler
      // survives into the next open.
      if (typeof activeCreateMenuCleanup === "function") {
        activeCreateMenuCleanup();
      } else {
        existing.remove();
      }
      anchorBtn.setAttribute("aria-expanded", "false");
      anchorBtn.removeAttribute("aria-controls");
      return;
    }
    const wbAvailable = whiteboardAvailableFromCaps();
    const menu = document.createElement("div");
    menu.id = "artifacts-create-menu";
    menu.className = "artifacts-create-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Create artifact");
    menu.innerHTML = `
      <button class="artifacts-create-item" type="button" role="menuitem" data-action="whiteboard"${wbAvailable ? "" : " disabled"}>
        <i class="ph ph-chalkboard"></i>
        <span class="artifacts-create-label">Whiteboard</span>
        ${wbAvailable ? "" : '<span class="artifacts-create-locked"><i class="ph ph-lock"></i> Unavailable</span>'}
      </button>
      <button class="artifacts-create-item" type="button" role="menuitem" data-action="plexiscribe">
        <i class="ph ph-file-text"></i>
        <span class="artifacts-create-label">Plexiscribe</span>
      </button>
      <button class="artifacts-create-item" type="button" role="menuitem" data-action="plexiscript">
        <i class="ph ph-code-block"></i>
        <span class="artifacts-create-label">Plexiscript</span>
      </button>
      <button class="artifacts-create-item" type="button" role="menuitem" data-action="upload">
        <i class="ph ph-upload-simple"></i>
        <span class="artifacts-create-label">Upload</span>
      </button>
    `;
    // The "+" control is a disclosure for this menu: expose that relationship
    // and keep aria-expanded in sync on every open/close path below. Name the
    // whole menu here; closeMenu removes it because the menu node is removed
    // (not hidden) on close, so a stale reference must not linger.
    anchorBtn.setAttribute("aria-haspopup", "menu");
    anchorBtn.setAttribute("aria-controls", menu.id);
    anchorBtn.setAttribute("aria-expanded", "true");
    document.body.appendChild(menu);

    // Roving tabindex: exactly one item is in the tab order, and disabled
    // actions never receive focus. Opening the menu focuses the first enabled
    // item so subsequent keystrokes are delivered to the menu.
    const menuItems = [...menu.querySelectorAll(".artifacts-create-item")];
    const enabledItems = menuItems.filter((item) => !item.disabled);
    const setRovingTabindex = (item) => {
      menuItems.forEach((el) => el.setAttribute("tabindex", el === item ? "0" : "-1"));
    };
    if (enabledItems.length) {
      setRovingTabindex(enabledItems[0]);
      enabledItems[0].focus();
    }

    // artifacts.css caps the box; the shared clamp keeps it in the 8px gutter.
    placeMenuInViewport(menu, anchorBtn);

    const closeMenu = ({ restoreFocus = false } = {}) => {
      document.removeEventListener("click", onDocClick, true);
      document.removeEventListener("keydown", onMenuKeydown, true);
      menu.remove();
      if (activeCreateMenuCleanup === closeMenu) activeCreateMenuCleanup = null;
      anchorBtn.setAttribute("aria-expanded", "false");
      anchorBtn.removeAttribute("aria-controls");
      if (restoreFocus) anchorBtn.focus();
    };
    const onDocClick = (e) => {
      if (menu.contains(e.target) || anchorBtn.contains(e.target)) return;
      closeMenu();
    };
    const onMenuKeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu({ restoreFocus: true });
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (!enabledItems.length) return;
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const current = enabledItems.indexOf(document.activeElement);
      const next = current === -1
        ? enabledItems[dir === 1 ? 0 : enabledItems.length - 1]
        : enabledItems[(current + dir + enabledItems.length) % enabledItems.length];
      setRovingTabindex(next);
      next.focus();
    };
    activeCreateMenuCleanup = closeMenu;
    document.addEventListener("click", onDocClick, true);
    document.addEventListener("keydown", onMenuKeydown, true);

    menu.querySelector('[data-action="whiteboard"]').addEventListener("click", () => {
      closeMenu();
      if (!wbAvailable) {
        if (typeof window.showToast === "function") {
          const msg = (uiState.capabilities?.artifacts_whiteboard?.message) ||
            "The whiteboard feature is currently unavailable.";
          window.showToast(msg, "error");
        }
        return;
      }
      if (typeof window.createWhiteboard === "function") {
        void window.createWhiteboard();
      }
    });
    menu.querySelector('[data-action="plexiscribe"]')?.addEventListener("click", () => {
      closeMenu();
      if (typeof window.createPlexiscribe === "function") {
        void window.createPlexiscribe();
      } else {
        window.showToast("Plexiscribe is not available.", "error");
      }
    });
    menu.querySelector('[data-action="plexiscript"]')?.addEventListener("click", () => {
      closeMenu();
      if (typeof window.createPlexiscript === "function") {
        void window.createPlexiscript();
      } else {
        window.showToast("Plexiscript is not available.", "error");
      }
    });
    const uploadItem = menu.querySelector('[data-action="upload"]');
    if (uploadItem) {
      uploadItem.addEventListener("click", () => {
        closeMenu();
        if (typeof window.showToast === "function") {
          window.showToast("Use the message composer to upload a file.", "info");
        }
      });
    }
  }

  function syncCreateButton() {
    const btn = $("artifacts-new-btn");
    if (btn) btn.classList.toggle("hidden", !currentCanCreate());
  }

  function renderTypeFilter() {
    // Build the type segmented control from TYPE_META so the filter can never
    // drift out of sync with the type metadata (the static HTML previously
    // omitted plexiscribe/plexiscript/sum/stash).
    const typeSeg = $("artifacts-type-filter");
    if (!typeSeg) return;
    typeSeg.innerHTML = "";

    const all = document.createElement("button");
    all.className = "artifact-type-btn active";
    all.id = "artifacts-tab-all";
    all.setAttribute("role", "tab");
    all.setAttribute("aria-selected", "true");
    all.setAttribute("aria-controls", "artifacts-list");
    all.setAttribute("tabindex", "0");
    all.type = "button";
    all.dataset.type = "all";
    all.innerHTML = '<i class="ph ph-squares-four"></i>All';
    typeSeg.appendChild(all);

    TYPE_ORDER.forEach((t) => {
      const meta = TYPE_META[t];
      if (!meta) return;
      const btn = document.createElement("button");
      btn.className = "artifact-type-btn";
      btn.id = `artifacts-tab-${t}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", "false");
      btn.setAttribute("aria-controls", "artifacts-list");
      btn.setAttribute("tabindex", "-1");
      btn.type = "button";
      btn.dataset.type = t;
      btn.innerHTML = `<i class="ph ${meta.icon}"></i>${escapeHtmlText(meta.label)}`;
      typeSeg.appendChild(btn);
    });

    typeSeg.querySelectorAll("[data-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        uiState.type = btn.dataset.type;
        typeSeg.querySelectorAll("[data-type]").forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
          b.setAttribute("tabindex", "-1");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        btn.setAttribute("tabindex", "0");
        const panel = $("artifacts-list");
        if (panel) panel.setAttribute("aria-labelledby", btn.id);
        renderList();
      });

      // A tablist is a single Tab stop: arrows (and Home/End) move focus and
      // activate with automatic activation. .click() runs the shared
      // selection path above so aria-selected and the tabpanel label stay in
      // sync with the newly selected tab.
      btn.addEventListener("keydown", (event) => {
        const tabs = Array.from(typeSeg.querySelectorAll(".artifact-type-btn"));
        const index = tabs.indexOf(btn);
        if (index < 0) return;
        let next;
        switch (event.key) {
          case "ArrowRight":
          case "ArrowDown":
            next = (index + 1) % tabs.length;
            break;
          case "ArrowLeft":
          case "ArrowUp":
            next = (index - 1 + tabs.length) % tabs.length;
            break;
          case "Home":
            next = 0;
            break;
          case "End":
            next = tabs.length - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        tabs[next].focus();
        tabs[next].click();
      });
    });
  }

  function wireControls() {
    renderTypeFilter();

    const search = $("artifacts-search");
    if (search) {
      const clearBtn = $("artifacts-search-clear");
      // renderList() walks every loaded artifact and rebuilds the DOM. On a
      // large library that is far more work than a keystroke needs, so coalesce
      // bursts of input into one render.
      let searchTimer = null;
      // One clear path for the X button and for Escape: reset BOTH the input
      // and the module filter state, then render synchronously so a pending
      // debounced keystroke can never repaint the stale filtered rows. Scope /
      // account state (AppState.currentChannel/currentServer) is never touched.
      const clearSearch = () => {
        window.clearTimeout(searchTimer);
        searchTimer = null;
        search.value = "";
        uiState.search = "";
        if (clearBtn) clearBtn.hidden = true;
        renderList();
        search.focus();
      };
      search.addEventListener("input", () => {
        uiState.search = search.value.trim();
        if (clearBtn) clearBtn.hidden = !search.value;
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => renderList(), 150);
      });
      search.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && search.value) {
          event.preventDefault();
          clearSearch();
        }
      });
      if (clearBtn) {
        clearBtn.addEventListener("click", clearSearch);
        clearBtn.hidden = !search.value;
      }
    }

    const sortSel = $("artifacts-sort");
    if (sortSel) {
      sortSel.addEventListener("change", () => {
        uiState.sort = sortSel.value;
        renderList();
      });
    }

    const newBtn = $("artifacts-new-btn");
    if (newBtn) {
      newBtn.setAttribute("aria-haspopup", "menu");
      newBtn.setAttribute("aria-expanded", "false");
      newBtn.addEventListener("click", () => openCreateMenu(newBtn));
    }

    const closeBtn = $("artifacts-close-btn");
    // Close, don't toggle: route through closeArtifactsPane so the Back
    // guard unregisters (popping its marker) exactly like a Back dismissal.
    if (closeBtn) closeBtn.addEventListener("click", () => closeArtifactsPane($("artifacts-pane")));
  }

  function init() {
    if (window.AppState && !Object.prototype.hasOwnProperty.call(window.AppState, "currentConversation")) {
      // Ensure explicit DM conversation scope is tracked for artifact calls.
      Object.defineProperty(window.AppState, "currentConversation", {
        get() {
          const scope = getScope();
          return scope.conversation_id || null;
        },
        configurable: true,
      });
    }
    wireControls();
    syncCreateButton();
    syncToggleLabel();
    document.addEventListener("click", (e) => {
      const toggle = e.target.closest("#artifacts-toggle-btn");
      if (toggle) {
        togglePane();
        return;
      }
      // Preview-only chat artifact cards: route to the Suite app. Editors
      // must never mount inside the chat transcript.
      const openBtn = e.target.closest(".message-artifact-open");
      if (openBtn) {
        const card = openBtn.closest(".message-artifact-card");
        openArtifactInSuite(
          openBtn.dataset.suiteApp,
          openBtn.dataset.artifactId ||
            (card && card.dataset && card.dataset.artifactId) ||
            null,
        );
      }
    });
  }

  // ---- Inline message rendering (used by message-renderer) ---------------

  // Chat artifact cards are PREVIEW-ONLY: they never host an editor. Each
  // editable type routes to its PlexiSuite app via a single primary action.
  const SUITE_APP_BY_TYPE = {
    plexiscribe: { id: "plexiscribe", label: "Scribe" },
    plexiscript: { id: "plexiscript", label: "Script" },
    whiteboard: { id: "plexiboard", label: "Board" },
    sum: { id: "plexisum", label: "Sum" },
    stash: { id: "plexistash", label: "Stash" },
    upload: { id: "plexistash", label: "Stash" },
    file: { id: "plexistash", label: "Stash" },
  };
  // The open action's app id is read back from a data-suite-app DOM attribute
  // when a card is clicked. Only ids this renderer emits may drive navigation,
  // so an injected/mismatched attribute cannot route to an arbitrary app.
  const SUITE_APP_IDS = new Set(Object.values(SUITE_APP_BY_TYPE).map((a) => a.id));

  function suiteAppForType(type) {
    // Same inherited-key rule as typeMeta(): the type is server-controlled,
    // so only an own mapping may produce a Suite deep-link action. An
    // inherited/polluted key must fall through to "no action" rather than a
    // caller-supplied object whose fields drive the card's data-* attributes.
    return Object.prototype.hasOwnProperty.call(SUITE_APP_BY_TYPE, type)
      ? SUITE_APP_BY_TYPE[type]
      : null;
  }

  /**
   * Build a Suite deep-link hash (`#app=<appId>&<objParam>=<id>` plus the
   * current chat context) so the launcher restores the chat context when the
   * user comes back. Both the old and new shells understand this scheme.
   */
  function suiteRouteHash(appId, objectId) {
    const params = new URLSearchParams({ app: appId });
    const objParam =
      appId === "plexistash"
        ? "item"
        : appId === "plexisum"
          ? "workbook"
          : "artifact";
    const safeId = objectId != null && String(objectId) !== ""
      ? String(objectId)
      : null;
    if (safeId) params.set(objParam, safeId);

    const channel = window.AppState?.currentChannel;
    const server = window.AppState?.currentServer;
    const serverId = server?.id || channel?.server_id;
    const channelType = channel?.channel_type;
    const isConversation =
      channelType === "dm" ||
      channelType === "group_dm" ||
      channelType === "notes" ||
      !serverId ||
      String(serverId) === "0";
    if (!isConversation && serverId != null) params.set("server", String(serverId));
    if (channel?.id != null) {
      params.set(isConversation ? "conversation" : "channel", String(channel.id));
    }
    return `#${params.toString()}`;
  }

  /** Route to the Suite workspace for an artifact (never opens an editor in chat). */
  function openArtifactInSuite(appId, objectId) {
    if (!appId || !SUITE_APP_IDS.has(String(appId))) return;
    window.location.hash = suiteRouteHash(appId, objectId);
  }

  function artifactPreviewText(message, type) {
    const raw = String(
      message.artifact_preview ||
        message.metadata?.preview ||
        message.content ||
        "",
    )
      .replace(/^📎\s*/, "")
      .trim();
    if (!raw) return "";
    const max =
      type === "plexiscript" || type === "transcript" ? 160 : 140;
    return raw.length > max ? raw.slice(0, max).trimEnd() + "…" : raw;
  }

  function renderInlineArtifactCard(message) {
    const artifactId =
      (message.metadata && message.metadata.artifact_id) ||
      message.artifact_id ||
      null;
    if (!artifactId) return "";
    const type = message.artifact_type || "artifact";
    const meta = typeMeta(type);
    const title = message.artifact_title || message.title || (message.content || "").replace(/^📎\s*/, "") || "Artifact";
    const preview = artifactPreviewText(message, type);
    const extra = [];
    if (message.recorded) extra.push({ icon: "ph-record", text: "Recorded" });
    if (message.has_transcript) extra.push({ icon: "ph-text-align-left", text: "Transcript" });
    const metaHtml = extra
      .map(
        (m) =>
          `<span class="artifact-inline-badge"><i class="ph ${m.icon}"></i>${escapeHtmlText(m.text)}</span>`,
      )
      .join("");
    // Exactly ONE primary action per card, routed to the owning Suite app.
    // Voice/transcript artifacts have no suite surface and stay preview-only.
    const suiteApp = suiteAppForType(type);
    const actionHtml = suiteApp
      ? `<button type="button" class="btn btn-primary btn-sm message-artifact-open"` +
        ` data-suite-app="${escapeHtmlText(suiteApp.id)}"` +
        ` data-artifact-id="${escapeHtmlText(String(artifactId))}"` +
        ` title="Open in ${escapeHtmlText(suiteApp.label)}"` +
        ` aria-label="Open in ${escapeHtmlText(suiteApp.label)}">` +
        `<i class="ph ph-arrow-up-right"></i> Open in ${escapeHtmlText(suiteApp.label)}</button>`
      : "";
    return `
      <div class="message-artifact-card message-artifact-preview" data-artifact-id="${escapeHtmlText(String(artifactId))}" data-artifact-type="${escapeHtmlText(type)}">
        <div class="message-artifact-head">
          <div class="message-artifact-icon"><i class="ph ${escapeHtmlText(meta.icon)}"></i></div>
          <div class="message-artifact-body">
            <div class="message-artifact-label">${escapeHtmlText(meta.label)}</div>
            <div class="message-artifact-title">${escapeHtmlText(title)}</div>
          </div>
        </div>
        ${preview ? `<div class="message-artifact-preview-text">${escapeHtmlText(preview)}</div>` : ""}
        ${extra.length ? `<div class="message-artifact-badges">${metaHtml}</div>` : ""}
        ${actionHtml ? `<div class="message-artifact-actions">${actionHtml}</div>` : ""}
      </div>
    `;
  }

  function isArtifactMessage(message) {
    return (
      message &&
      (message.message_type === "artifact" ||
        (message.metadata && message.metadata.artifact_id))
    );
  }

  /**
   * Serialize artifact messages into the export entry shape expected by the
   * transcript export (used when exporting chat history so voice calls,
   * transcripts and uploads appear as structured entries rather than plain
   * text). Mirrors the inline-message shape emitted by the backend.
   *
   * @param {Array<object>} messages - Messages for a channel/conversation.
   * @returns {Array<object>} Entries with type, title, recorded, has_transcript,
   *   artifact_id and timestamp.
   */
  function serializeArtifactMessages(messages) {
    if (!Array.isArray(messages)) return [];
    return messages
      .filter((m) => isArtifactMessage(m))
      .map((m) => ({
        type: m.artifact_type || "artifact",
        title:
          m.artifact_title ||
          (m.content || "").replace(/^📎\s*/, "") ||
          "Artifact",
        recorded: Boolean(m.recorded),
        has_transcript: Boolean(m.has_transcript),
        artifact_id:
          (m.metadata && m.metadata.artifact_id) || String(m.id || ""),
        timestamp: m.created_at || null,
      }));
  }

  return {
    init,
    togglePane,
    openPane,
    closePane,
    refresh,
    isOpen,
    isArtifactMessage,
    renderInlineArtifactCard,
    serializeArtifactMessages,
    getScope,
    suiteAppForType,
    openArtifactInSuite,
  };
})();

window.ArtifactsPane = ArtifactsPane;

export { ArtifactsPane };
