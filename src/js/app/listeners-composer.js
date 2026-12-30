// Event listener wiring for the composer and the shell.

import {
} from '../suite/shared/navigation.js';
import { openPollComposerGlobal } from './composer-poll.js';
import { clearAttachmentPreviews } from './attachments.js';
import { renderAttachmentPreviews, queueAttachmentError } from './attachments.js';
import {
  SLOWMODE_CUSTOM,
  SLOWMODE_DEFAULT,
  SLOWMODE_PRESETS,
  slowmodeRawValue,
  validateSlowmode,
} from './slowmode-validate.js';
import {
  SLASH_COMMANDS,
  SLASH_MODES,
  filterSlashCommands,
  getSlashPopupState,
} from './slash-commands.js';
import { wireInviteCopy } from './invite-copy.js';
import { saveDraft, clearDraft } from './composer-drafts.js';
import { describeInviteError, isDefinitiveInviteRefusal, takeJoinError } from '../modules/servers/invite-error.js';
import { JOIN_BUTTON_LABELS, applyDeadInviteParking, deadInviteParkingMessage, isDeadInviteParked, isSameInviteCode, parkDeadInvite, reviveJoinSubmitButton } from '../modules/servers/join-button-feedback.js';
import { flagFieldError, clearFieldError } from './form-field-errors.js';
import {
  initCreateChannelAnnouncer,
  announceCreateChannelError,
  clearCreateChannelAnnouncement,
} from './create-channel-error-announcer.js';
import { createCreationDraftGuard } from './creation-draft.js';



/**
 * Arm an unsaved-draft veto on a static creation dialog. Every dismissal path
 * -- the shared Escape / overlay / [data-close] handlers and programmatic
 * closes -- funnels through closeModal(), which consults `_mayClose`, so one
 * veto here protects them all. Typing or changing any form control raises the
 * flag; it is cleared on a confirmed discard and on a successful submit.
 */
function armCreationDraftGuard(modalId, formId) {
  const modal = document.getElementById(modalId);
  const form = document.getElementById(formId);
  if (!modal || !form) return null;

  const guard = createCreationDraftGuard();
  modal._creationDraftGuard = guard;
  form.addEventListener('input', guard.markDirty);
  form.addEventListener('change', guard.markDirty);
  modal._mayClose = () => guard.mayClose((message) => window.confirm?.(message));
  return guard;
}

export function setupComposerListeners() {
  console.log("Setting up event listeners...");

  // The Edit Profile dialog has its own unsaved-draft veto; these static
  // creation forms did not, so Escape / overlay / Cancel silently dropped a
  // typed server or channel name -- and, for the join form, a Back press
  // dropped a typed invite code the same way.
  armCreationDraftGuard('create-server-modal', 'create-server-form');
  armCreationDraftGuard('join-server-modal', 'join-server-form');
  armCreationDraftGuard('create-channel-modal', 'create-channel-form');

  // Create the assertive live region while the form is being wired, so it is
  // already in the accessibility tree before an async submit error arrives.
  initCreateChannelAnnouncer();

  // Robust handling for the message input "+" button
  const specialBtn = document.getElementById("special-create-btn");
  if (specialBtn) {
    console.log("Plus button found, adding robust listeners");
    const handlePlus = (e) => {
      console.log("Plus button trigger:", e.type);
      e.preventDefault();
      e.stopPropagation();

      if (
        typeof window.ContextMenu === "undefined" ||
        !window.ContextMenu.show
      ) {
        console.warn("ContextMenu not ready, falling back to direct poll open");
        openPollComposerGlobal();
        return;
      }

      const rect = specialBtn.getBoundingClientRect();
      window.ContextMenu.show(rect.left, rect.top - 10, [
        {
          label: "Create Poll",
          icon: "chart-bar",
          action: "poll",
          handler: () => openPollComposerGlobal(),
        },
        {
          label: "Attach File",
          icon: "paperclip",
          action: "attach",
          handler: () => document.getElementById("attach-btn")?.click(),
        },
      ]);

      // Adjust ContextMenu position to be above the button
      const menuEl = document.getElementById("context-menu");
      if (menuEl) {
        setTimeout(() => {
          const height = menuEl.offsetHeight || 120;
          menuEl.style.top = `${rect.top - height - 12}px`;
          menuEl.style.left = `${rect.left}px`;
          console.log("Menu positioned above button");
        }, 0);
      }
    };

    // Use mousedown for faster response than click
    specialBtn.addEventListener("mousedown", handlePlus);
    // Also keep pointerdown for touch devices
    specialBtn.addEventListener("pointerdown", handlePlus);
    // Intercept click to prevent any other behaviors. Keyboard activation of
    // the focused button (Enter/Space) arrives as a click with detail 0 and no
    // pointerdown/mousedown, so the pointer handlers above never ran; route it
    // through the same opener instead of swallowing it, or keyboard users can
    // never reach the Create/Attach menu (the paperclip button is hidden).
    specialBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.detail === 0) handlePlus(e);
    });
  } else {
    console.error("Plus button (#special-create-btn) not found in DOM!");
  }

  document.getElementById("add-server-btn")?.addEventListener("click", () => {
    window.openModal("add-server-modal");
  });

  document
    .getElementById("back-to-add-server")
    ?.addEventListener("click", () => {
      // Back dismisses the create-server dialog too. If the user cancels
      // the warning, stay here instead of stacking the chooser on top of a
      // still-open dialog. A true result already cleared the guard, so
      // closeModal() will not ask again.
      const guard = document.getElementById("create-server-modal")?._creationDraftGuard;
      if (guard && !guard.mayClose((message) => window.confirm?.(message))) return;
      window.closeModal("create-server-modal");
      window.openModal("add-server-modal");
    });

  document
    .getElementById("back-to-add-server-join")
    ?.addEventListener("click", () => {
      // Back dismisses the join-server dialog too, and closeModal() resets
      // its form. Mirror the create-server Back above: confirm a discard of
      // a typed invite code first, and stay here if the user cancels instead
      // of stacking the chooser on top of a still-open dialog.
      const guard = document.getElementById("join-server-modal")?._creationDraftGuard;
      if (guard && !guard.mayClose((message) => window.confirm?.(message))) return;
      window.closeModal("join-server-modal");
      window.openModal("add-server-modal");
    });

  // The add-server choice tiles are <div>s, so give pointer and keyboard
  // callers one activation path: Enter/Space run the same modal state change
  // as a click. Pin the opened dialog's opener to the chosen tile so the
  // shared modal stack returns focus there when that dialog closes.
  const activateServerOption = (tile, modalId) => {
    window.closeModal("add-server-modal");
    window.openModal(modalId);
    const opened = document.getElementById(modalId);
    if (opened && tile) opened._previouslyFocused = tile;
  };

  for (const [id, modalId] of [
    ["create-server-option", "create-server-modal"],
    ["join-server-option", "join-server-modal"],
  ]) {
    const tile = document.getElementById(id);
    if (!tile) continue;
    tile.addEventListener("click", () => activateServerOption(tile, modalId));
    tile.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      activateServerOption(tile, modalId);
    });
  }

  // Re-entry guard for the create-server submit. Disabling the button alone
  // does not stop implicit form submission (Enter in the name field) or a
  // programmatic submit, so a second submit while the first create was
  // pending fired window.createServer() again and made a duplicate server.
  // Mirrors channelSubmitInFlight on the create-channel handler below.
  let createServerSubmitInFlight = false;

  document
    .getElementById("create-server-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (createServerSubmitInFlight) return;
      const name = document.getElementById("server-name").value.trim();
      const description = document
        .getElementById("server-description")
        .value.trim();
      const templateInput = document.querySelector(
        'input[name="server-template"]:checked',
      );
      const template = templateInput ? templateInput.value : "blank";
      const error = document.getElementById("create-server-error");
      const submitBtn = e.target.querySelector('button[type="submit"]');

      clearFieldError("server-name", "create-server-error");
      if (!name) {
        flagFieldError("server-name", "create-server-error", "Server name is required");
        return;
      }

      // Prevent double-click/spam by disabling button
      createServerSubmitInFlight = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
        submitBtn.dataset.originalText = 'Create';
        submitBtn.innerHTML = window.renderSpinner('sm') + ' Creating...';
      }

      try {
        const result = await window.createServer(name, description || null, template);
        if (result) {
          // Persisted: clear the guard before the shared close consults it.
          document.getElementById("create-server-modal")?._creationDraftGuard?.clear();
          window.closeModal("create-server-modal");
          // Reset form including template selection
          e.target.reset();
        }
      } finally {
        // Re-enable button
        createServerSubmitInFlight = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.removeAttribute("aria-busy");
          submitBtn.innerHTML = submitBtn.dataset.originalText || 'Create';
        }
      }
    });

  // A code whose redeem was definitively refused (expired / revoked /
  // use-capped) is parked here as {code, error}: the submit button then
  // stays disabled as "Invite unavailable" instead of being restored to
  // an inviting "Join Server" for the same dead code still in the field,
  // where every extra click (or Enter) re-spent a redeem attempt against
  // the guess budget. Editing the field to a different code revives the
  // button (reviveJoinSubmitButton); unknown/network refusals never park.
  let deadJoin = null;
  const joinFormEl = document.getElementById("join-server-form");
  joinFormEl?.addEventListener("input", (e) => {
    if (!deadJoin || e.target?.id !== "invite-code") return;
    const btn = joinFormEl.querySelector('button[type="submit"]');
    if (reviveJoinSubmitButton(btn, deadJoin.code, e.target.value)) {
      deadJoin = null;
    }
  });

  document
    .getElementById("join-server-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = document.getElementById("invite-code").value.trim();
      const error = document.getElementById("join-server-error");
      const submitBtn = e.target.querySelector('button[type="submit"]');

      if (!code) {
        flagFieldError("invite-code", "join-server-error", "Invite code is required");
        return;
      }

      // Enter-key implicit submission can bypass a disabled submit
      // button, so refuse the parked dead code here too rather than
      // spending another redeem attempt on it. Compare normalized
      // invites, not raw field strings: the field may hold the bare
      // code or the full /invite/ link form of the same dead invite.
      if (deadJoin && isSameInviteCode(code, deadJoin.code)) {
        error.textContent = "Invite is invalid, expired, revoked, or has already been used";
        flagFieldError("invite-code", "join-server-error", describeInviteError(deadJoin.error));
        return;
      }

      // Another surface (in-message button, QR scan, invite deep link) may
      // already have parked this invite as dead this session. The local
      // deadJoin above only knows this form's own refusals, so without the
      // shared registry a parked code typed/pasted here re-spent a redeem
      // attempt. Refuse it here instead, and adopt the park locally so
      // editing away (and back) keeps the terminal button state.
      if (isDeadInviteParked(code)) {
        const parkedMessage =
          deadInviteParkingMessage(code) ||
          "Invite is invalid, expired, revoked, or has already been used";
        deadJoin = { code, error: { message: parkedMessage } };
        error.textContent = "Invite is invalid, expired, revoked, or has already been used";
        flagFieldError("invite-code", "join-server-error", parkedMessage);
        applyDeadInviteParking(submitBtn, code);
        return;
      }
      let refusedDead = false;

      clearFieldError("invite-code", "join-server-error");
      error.textContent = "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.dataset.originalText = "Join Server";
        submitBtn.innerHTML = window.renderSpinner("sm") + " Joining...";
      }

      try {
        const result = await window.joinServer(code);
        if (result) {
          // Joined: clear the guard before the shared close consults it, so
          // a successful join is never reported as an unsaved draft.
          document.getElementById("join-server-modal")?._creationDraftGuard?.clear();
          window.closeModal("join-server-modal");
        } else {
          // A falsy result means the invite was refused: explain the common
          // causes in the inline assertive error, then flag the field with the
          // specific reason the join implementation recorded.
          const joinError = takeJoinError();
          error.textContent = "Invite is invalid, expired, revoked, or has already been used";
          flagFieldError("invite-code", "join-server-error", describeInviteError(joinError));
          if (isDefinitiveInviteRefusal(joinError)) {
            deadJoin = { code, error: joinError };
            // Park in the shared session registry too, so a re-rendered
            // message button, a QR rescan, or an invite deep link for the
            // same dead invite cannot revive it after this form refused it.
            parkDeadInvite(code, describeInviteError(joinError));
            refusedDead = true;
          }
        }
      } finally {
        if (submitBtn) {
          if (refusedDead) {
            // Terminal for this code: keep the button disabled under the
            // unavailable label until the field is edited to a new code.
            submitBtn.disabled = true;
            submitBtn.textContent = JOIN_BUTTON_LABELS.unavailable;
          } else {
            submitBtn.disabled = false;
            submitBtn.innerHTML = submitBtn.dataset.originalText || "Join Server";
          }
        }
      }
    });

  // Slowmode is a preset <select> plus a custom number input. Options come
  // from the shared preset list so the markup and the validator cannot
  // drift; a stored value that is not a preset is shown in the custom input
  // instead of being rounded away when a channel is edited.
  const slowmodeSelect = document.getElementById("channel-slowmode");
  const slowmodeCustom = document.getElementById("channel-slowmode-custom");
  if (slowmodeSelect?.options?.length === 0) {
    for (const preset of SLOWMODE_PRESETS) {
      const option = document.createElement("option");
      option.value = String(preset.seconds);
      option.textContent = preset.label;
      slowmodeSelect.appendChild(option);
    }
    const customOption = document.createElement("option");
    customOption.value = SLOWMODE_CUSTOM;
    customOption.textContent = "Custom…";
    slowmodeSelect.appendChild(customOption);
  }

  window.syncSlowmodeFields = () => {
    const isCustom = slowmodeSelect?.value === SLOWMODE_CUSTOM;
    // The whole slowmode group is hidden for voice/stage channels. A control
    // hidden with CSS is still a candidate for native constraint validation:
    // an out-of-range value left in this input silently blocked the form from
    // submitting, with no visible control to explain why. Disable it whenever
    // it is not shown -- disabled controls are barred from validation -- and
    // keep its value for when Custom is selected again.
    const slowmodeShown =
      !slowmodeSelect?.closest(".form-group")?.classList.contains("hidden");
    slowmodeCustom?.classList.toggle("hidden", !isCustom || !slowmodeShown);
    if (slowmodeCustom) slowmodeCustom.disabled = !isCustom || !slowmodeShown;
  };
  slowmodeSelect?.addEventListener("change", window.syncSlowmodeFields);

  // In-flight guard for the create/edit-channel submit. Unlike the
  // create-server and join-server handlers above, this one never disabled
  // its button, so a double-click (or Enter in the name field) while the
  // first request was pending fired a second createChannel() and made a
  // duplicate channel. Disabling alone would not stop implicit form
  // submission, so the re-entry check lives in the handler itself.
  let channelSubmitInFlight = false;

  document
    .getElementById("create-channel-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (channelSubmitInFlight) return;
      const form = e.target;
      const name = document.getElementById("channel-name").value.trim();
      const type = document.getElementById("channel-type").value;
      const topic = document.getElementById("channel-topic").value.trim();
      const slowmodePreset = document.getElementById("channel-slowmode")?.value;
      const slowmodeCustomValue = document.getElementById(
        "channel-slowmode-custom",
      )?.value;
      const rawSlowmode = slowmodeRawValue(slowmodePreset, slowmodeCustomValue);
      const receiptsEnabled =
        document.getElementById("channel-receipts")?.checked !== false;
      const error = document.getElementById("create-channel-error");
      const editId = form.dataset.editId;

      clearFieldError("channel-name", "create-channel-error");
      clearFieldError("channel-slowmode", "create-channel-error");
      clearFieldError("channel-slowmode-custom", "create-channel-error");
      if (!name) {
        flagFieldError("channel-name", "create-channel-error", "Channel name is required");
        return;
      }

      if (!AppState.currentServer) {
        error.textContent = "No server selected";
        announceCreateChannelError("No server selected");
        return;
      }

      // Reconcile the custom-input state with the select before validating:
      // a programmatic value change (or a leftover hidden value) must not
      // leave the wrong control enabled/disabled.
      window.syncSlowmodeFields?.();
      // Slowmode only applies to text-like channels; the field is hidden for
      // voice/stage, so validating (or flagging) it there would produce an
      // invisible error on a control the user cannot see or fix.
      const slowmodeApplies = TEXTUAL_CHANNEL_TYPES.has(type);
      const slowmodeValidation = slowmodeApplies
        ? validateSlowmode(rawSlowmode)
        : { ok: true, value: SLOWMODE_DEFAULT, error: "" };
      if (!slowmodeValidation.ok) {
        const slowmodeFieldId =
          slowmodePreset === SLOWMODE_CUSTOM
            ? "channel-slowmode-custom"
            : "channel-slowmode";
        flagFieldError(slowmodeFieldId, "create-channel-error", slowmodeValidation.error);
        return;
      }
      const slowmode = slowmodeValidation.value;

      const submitBtn = form.querySelector('button[type="submit"]');
      channelSubmitInFlight = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
      }
      try {
        let result;
        if (editId) {
          result = await window.updateChannel(editId, {
            name,
            topic: topic || null,
            // Hidden slowmode belongs to voice/stage: omitting it keeps the
            // stored value instead of overwriting it with a hidden field.
            ...(slowmodeApplies ? { slowmode_seconds: slowmode } : {}),
            read_receipts_enabled: receiptsEnabled,
          });
        } else {
          result = await window.createChannel(
            AppState.currentServer.id,
            name,
            type,
            topic || null,
            slowmode,
            receiptsEnabled,
          );
        }

        if (result) {
          document.getElementById("create-channel-modal")?._creationDraftGuard?.clear();
          clearCreateChannelAnnouncement();
          window.closeModal("create-channel-modal");
        }
      } finally {
        channelSubmitInFlight = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.removeAttribute("aria-busy");
        }
      }
    });

  const TEXTUAL_CHANNEL_TYPES = new Set(["text", "announcement"]);

  window.syncCreateChannelForm = () => {
    const channelType = document.getElementById("channel-type");
    const selectedType = channelType?.value || "text";
    const topicGroup = document
      .getElementById("channel-topic")
      ?.closest(".form-group");
    const slowmodeGroup = document
      .getElementById("channel-slowmode")
      ?.closest(".form-group");
    const receiptsGroup = document.getElementById("channel-receipts-group");
    const namePrefix = document.querySelector(
      "#create-channel-form .input-prefix",
    );
    const nameInput = document.getElementById("channel-name");
    const isTextual = TEXTUAL_CHANNEL_TYPES.has(selectedType);

    topicGroup?.classList.toggle("hidden", selectedType === "voice");
    slowmodeGroup?.classList.toggle("hidden", !isTextual);
    // Keep the slowmode controls' disabled state in step with the group:
    // a CSS-hidden number input still blocks native validation.
    window.syncSlowmodeFields?.();
    if (receiptsGroup) {
      if (isTextual) {
        receiptsGroup.classList.remove("hidden");
      } else {
        receiptsGroup.classList.add("hidden");
        const receiptsCheckbox = document.getElementById("channel-receipts");
        if (receiptsCheckbox) {
          receiptsCheckbox.checked = false;
        }
      }
    }
    if (namePrefix) {
      namePrefix.innerHTML = isTextual ? '<i class="ph ph-hash"></i>' : '<i class="ph ph-speaker-high"></i>';
    }
    if (nameInput) {
      if (selectedType === "voice") {
        nameInput.placeholder = "General";
      } else if (selectedType === "stage") {
        nameInput.placeholder = "Town Hall";
      } else if (selectedType === "announcement") {
        nameInput.placeholder = "announcements";
      } else {
        nameInput.placeholder = "new-channel";
      }
    }
  };

  window.resetCreateChannelModal = () => {
    const form = document.getElementById("create-channel-form");
    form?.reset();
    if (form) {
      delete form.dataset.editId;
    }

    const title = document.querySelector("#create-channel-modal h2");
    if (title) {
      title.textContent = "Create Channel";
    }

    const submitButton = document.getElementById("submit-channel-btn");
    if (submitButton) {
      submitButton.textContent = "Create Channel";
    }

    const typeField = document.getElementById("channel-type");
    if (typeField) {
      typeField.disabled = false;
      typeField.value = "text";
    }

    const slowmodeField = document.getElementById("channel-slowmode");
    if (slowmodeField) {
      slowmodeField.value = String(SLOWMODE_DEFAULT);
    }
    if (slowmodeCustom) {
      slowmodeCustom.value = "";
    }
    window.syncSlowmodeFields?.();

    const receiptsCheckbox = document.getElementById("channel-receipts");
    if (receiptsCheckbox) {
      receiptsCheckbox.checked = true;
    }

    const error = document.getElementById("create-channel-error");
    if (error) {
      error.textContent = "";
    }
    clearCreateChannelAnnouncement();
    clearFieldError("channel-name", "create-channel-error");
    clearFieldError("channel-slowmode", "create-channel-error");
    clearFieldError("channel-slowmode-custom", "create-channel-error");

    window.syncCreateChannelForm?.();
  };

  window.openCreateChannelModal = () => {
    window.resetCreateChannelModal?.();
    window.openModal("create-channel-modal");
  };

  document.getElementById("channel-type")?.addEventListener("change", () => {
    window.syncCreateChannelForm?.();
  });
  window.resetCreateChannelModal?.();

  document
    .getElementById("add-friend-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const identifier = document
        .getElementById("friend-identifier")
        .value.trim();
      const message = document.getElementById("friend-message").value.trim();
      const error = document.getElementById("add-friend-error");

      clearFieldError("friend-identifier", "add-friend-error");
      if (!identifier) {
        flagFieldError("friend-identifier", "add-friend-error", "User ID is required");
        return;
      }

      await window.sendFriendRequest(identifier, message || null);
      window.closeModal("add-friend-modal");
    });

  const messageForm = document.getElementById("message-form");
  const messageInput = document.getElementById("message-input");

  // In-flight guard for the composer. Enter is mapped to
  // messageForm.requestSubmit(), and the textarea used to be cleared only
  // after the awaited round trip, so a fast double-Enter (or key auto-repeat,
  // or an IME commit) could post the same text twice. One flag plus a
  // disabled/aria-busy submit button closes that window.
  let composerSendInFlight = false;
  const composerSubmitButton = messageForm?.querySelector(
    'button[type="submit"], .send-btn',
  );

  // The composer can be blocked outside a send: a server timeout or a channel
  // where this account has no messages.send permission. updateMessageInputStatus
  // publishes that through `composer:status`; keep the separate Send button in
  // step so a blocked draft cannot be submitted by clicking it (the textarea
  // is disabled, the button is its own tab stop). Seed from the DOM in case a
  // channel was selected before these listeners were wired.
  let composerBlocked = messageInput?.disabled === true;

  // Successful uploads keyed by the exact queued File object (and the channel
  // they were uploaded to). The queue surviving a refused send holds raw
  // Files, so without this a retry re-uploaded every file and orphaned a
  // fresh server-side copy per attempt. WeakMap: entries die with their File.
  const uploadedAttachmentCache = new WeakMap();

  function setComposerBusy(isBusy) {
    if (composerSubmitButton) {
      composerSubmitButton.disabled = isBusy;
      // A blocked composer stays disabled after the in-flight send settles.
      if (!isBusy && composerBlocked) composerSubmitButton.disabled = true;
      composerSubmitButton.setAttribute("aria-busy", isBusy ? "true" : "false");
    }
    messageInput?.setAttribute("aria-busy", isBusy ? "true" : "false");
  }

  messageInput?.addEventListener("composer:status", (event) => {
    composerBlocked = Boolean(event.detail?.blocked);
    if (composerSubmitButton && !composerSendInFlight) {
      composerSubmitButton.disabled = composerBlocked;
      composerSubmitButton.setAttribute("aria-disabled", composerBlocked ? "true" : "false");
    }
  });

  function currentDraftChannelId() {
    return AppState.currentChannel?.id;
  }

  // Identity of the account that owns this tab's composer. Captured before an
  // await and compared when it settles: a same-tab account switch reuses this
  // module, so a continuation from the previous account must not act in the
  // new one. Returns '' when no identity is known, so anonymous callers still
  // settle normally.
  function currentAccountId() {
    const id = AppState.currentUser?.id ?? AppState.currentUser?.user_id;
    return id == null ? '' : String(id);
  }

  function persistCurrentDraft() {
    // Some harnesses evaluate this file with imports stripped. Keep the draft
    // store optional so they still exercise the rest of the composer.
    if (typeof saveDraft !== "function") return;
    saveDraft(currentDraftChannelId(), messageInput?.value ?? "");
  }

  // The textarea stays editable while a send is in flight: the user may type
  // the next message, or switch channels and have another channel's draft
  // restored, before the request resolves. Clearing the box unconditionally
  // on success threw that newer text away even though it was never sent.
  // Clear only the submitted text, and only while the composer still belongs
  // to the channel that sent it; otherwise just drop the sent channel's draft.
  function settleSentDraft(submittedValue, sentChannelId) {
    const sameChannel =
      String(currentDraftChannelId() ?? '') === String(sentChannelId ?? '');
    if (sameChannel) {
      if (messageInput.value !== submittedValue) return;
      messageInput.value = "";
    }
    if (typeof clearDraft === "function") clearDraft(sentChannelId);
  }

  messageForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (composerSendInFlight || composerBlocked) return;

    var content = messageInput.value.trim();
    const hasAttachments =
      AppState.pendingAttachments && AppState.pendingAttachments.length > 0;

    if (!content && !hasAttachments) return;

    // Pin the draft's owner before the first await. A send that resolves after
    // the user navigated must clear the channel it was typed in, not whatever
    // channel is current at resolution time.
    const sendDraftChannelId = currentDraftChannelId();
    // Pin the account too: the attachment uploads below await the network, and
    // a same-tab account switch during that await reuses this composer. The
    // continuation must not send the previous account's text/files under the
    // new account's credentials.
    const sendAccountId = currentAccountId();
    // Snapshot the submitted text for the same reason: only this text may be
    // cleared from the box once the send succeeds.
    const submittedValue = messageInput.value;

    composerSendInFlight = true;
    setComposerBusy(true);
    try {

    // Handle personal notes separately
    if (AppState.currentChannel?.channel_type === "notes") {
      const saved = await window.sendPersonalNote(content);
      // Keep the note draft when the save is refused, matching the message path.
      if (saved === null) return;
      settleSentDraft(submittedValue, sendDraftChannelId);
      return;
    }

    const editId = messageInput.dataset.editId;

    if (editId) {
      const edited = await window.editMessage(editId, content);
      // Only drop the edit buffer when the server accepted the edit. On
      // failure the text stays in the box so it can be retried.
      if (edited !== null) {
        // The PATCH may resolve after a channel switch restored another
        // channel's draft (and another edit) into the shared textarea: only
        // clear the marker this submit owned. settleSentDraft already scopes
        // the text clear to the submitted channel.
        if (String(messageInput.dataset.editId ?? "") === String(editId)) {
          delete messageInput.dataset.editId;
        }
        settleSentDraft(submittedValue, sendDraftChannelId);
      }
    } else {
      // Upload attachments in parallel if any
      if (hasAttachments) {
        const uploadPromises = AppState.pendingAttachments.map(async (file) => {
          // Reuse an upload that already succeeded for this File in this
          // channel (a retry after a refused send); uploads are
          // channel-scoped, so a cached entry for another channel is ignored.
          const uploadChannelId = AppState.currentChannel?.id ?? null;
          const cachedUpload = uploadedAttachmentCache.get(file);
          if (uploadChannelId !== null && cachedUpload?.channelId === uploadChannelId) {
            return { file, result: cachedUpload.uploaded };
          }
          try {
            const result = await PlexiAPI.uploadAttachment(
              AppState.currentChannel.id,
              file,
            );
            if (result.error) {
              window.showToast(
                `Failed to upload ${file.name}: ${result.error.message}`,
                "error",
              );
              return null;
            }
            if (file && typeof file === "object") {
              uploadedAttachmentCache.set(file, { channelId: uploadChannelId, uploaded: result });
            }
            return { file, result };
          } catch {
            window.showToast(`Upload error for ${file.name}`, "error");
            return null;
          }
        });

        // Show inline loading indicator for uploads
        const uploadStatus = document.getElementById('attachment-upload-status') || (() => {
          const el = document.createElement('div');
          el.id = 'attachment-upload-status';
          el.className = 'inline-loading';
          // Announce the transient progress to assistive tech: without a live
          // region "Uploading N file(s)..." was purely visual.
          el.setAttribute('role', 'status');
          el.setAttribute('aria-live', 'polite');
          el.setAttribute('aria-atomic', 'true');
          document.getElementById('attachment-preview-container')?.appendChild(el);
          return el;
        })();
        if (uploadStatus) uploadStatus.innerHTML = window.renderInlineLoading(`Uploading ${AppState.pendingAttachments.length} file(s)...`);
        const uploadResults = await Promise.all(uploadPromises);
        // A queued file can be removed while its upload is in flight: the
        // preview chips stay interactive during a send. The upload list was
        // snapshotted before the await, so a removed file would otherwise
        // ride along with the message even though the user cancelled it.
        // Reconcile with the live queue and keep only files the composer
        // still holds. A file pasted mid-flight was never in the upload list
        // and stays queued for the next message either way.
        const stillQueued = new Set(AppState.pendingAttachments || []);
        const results = uploadResults.filter(
          (r) => r !== null && stillQueued.has(r.file),
        );

        // The account changed while the uploads were in flight. Sending now
        // would post the previous account's message and files as the new
        // account into whatever channel is current; the switch reconciliation
        // already cleared this composer's queue for the new account. Drop the
        // continuation and leave the composer idle.
        if (sendAccountId !== currentAccountId()) {
          uploadStatus?.remove();
          return;
        }

        // The channel changed while the uploads were in flight. The files
        // above were uploaded under the channel that owned this draft, and
        // sendMessage below routes to AppState.currentChannel at call time:
        // continuing would post this channel's text and files into the new
        // channel. Drop the continuation and keep the queue (and the saved
        // draft) so nothing the user picked is lost; they can send it from
        // wherever they are now.
        if (String(currentDraftChannelId() ?? "") !== String(sendDraftChannelId ?? "")) {
          uploadStatus?.remove();
          return;
        }

        if (results.length === 0) {
          // Every upload was refused. Keep the draft and the file queue so the
          // user can retry without re-picking the files.
          uploadStatus?.remove();
          return;
        }

        // Group all successful attachments into the message
        const attachments = results.map((res) => {
          const uploaded = res.result || res;
          return {
            filename: res.file.name,
            content_type: uploaded.content_type,
            size: uploaded.size,
            url: uploaded.url,
            hash: uploaded.hash,
            metadata: {
              file_id: uploaded.id,
              thumbnails: uploaded.thumbnails || null,
            },
          };
        });

        const sent = await window.sendMessage(
          content || "",
          AppState.replyingTo?.id || null,
          attachments,
        );
        // If the message itself failed after the uploads succeeded, leave
        // the draft and the attachment queue intact so a retry does not
        // re-upload the files.
        if (sent === null) {
          uploadStatus?.remove();
          return;
        }
        settleSentDraft(submittedValue, sendDraftChannelId);
        // Drop only the files this send actually carried. A file pasted (or
        // picked) while the upload was in flight is not in `results` — the
        // upload list was snapshotted before it was queued — so clearing the
        // whole queue here silently discarded a file the user had just seen
        // previewed but that was never sent. Keep any such file queued for
        // the next message and re-render its preview instead of clearing it.
        const sentFiles = new Set(results.map((res) => res.file).filter(Boolean));
        AppState.pendingAttachments = (AppState.pendingAttachments || []).filter(
          (file) => !sentFiles.has(file),
        );
        if (AppState.pendingAttachments.length > 0) {
          renderAttachmentPreviews();
        } else {
          clearAttachmentPreviews();
        }
        for (const res of results) {
          if (res.file) uploadedAttachmentCache.delete(res.file);
        }
        // The upload indicator is a transient loading state: once the message
        // carrying the files is accepted, clear it too. Otherwise a successful
        // send leaves "Uploading N file(s)..." pinned under the composer forever.
        uploadStatus?.remove();
        if (typeof clearDraft === "function") clearDraft(sendDraftChannelId);
      } else if (content) {
        const sent = await window.sendMessage(
          content,
          AppState.replyingTo?.id || null,
        );
        // Leave the draft in the box on failure so it can be retried.
        if (sent === null) return;
        settleSentDraft(submittedValue, sendDraftChannelId);
      }
    }
    } finally {
      // Runs on every exit path, including the early returns above, so the
      // composer can never be left permanently locked. Re-measure here too:
      // a successful send clears the textarea programmatically, with no
      // `input` event to shrink it back from the 220px cap.
      composerSendInFlight = false;
      setComposerBusy(false);
      resizeComposer();
    }
  });

  // Auto-growing the textarea reads scrollHeight right after writing height,
  // which forces a synchronous layout on every keystroke. Coalesce to one
  // measurement per animation frame.
  let composerResizeFrame = null;

  // One measurement path for the composer height. Typed input is not the only
  // way the value changes: a successful send clears the box, Escape cancels an
  // edit, and channel navigation restores a saved draft. None of those emit an
  // `input` event, so without this helper the inline height goes stale — an
  // emptied composer stays pinned at the 220px cap and a restored multi-line
  // draft stays collapsed behind its own scrollbar.
  function resizeComposer() {
    if (typeof messageInput?.style === "undefined") return;
    if (composerResizeFrame !== null) cancelAnimationFrame(composerResizeFrame);
    composerResizeFrame = requestAnimationFrame(() => {
      composerResizeFrame = null;
      messageInput.style.height = "auto";
      messageInput.style.height = Math.min(messageInput.scrollHeight, 220) + "px";
    });
  }

  // Other modules set the value programmatically (draft restore, toolbar
  // inserts). Let them request a remeasure without synthesising an `input`
  // event, which would also fire typing indicators and duplicate draft writes.
  messageInput?.addEventListener("composer:resize", resizeComposer);

  messageInput?.addEventListener("input", (e) => {
    // Persist on every keystroke so a reload (not just a channel switch) can
    // restore the draft. Channel navigation is additionally covered by the
    // capture in selectChannel, which also sees programmatic value changes.
    persistCurrentDraft();
    resizeComposer();
    // If input is empty, stop typing indicator
    if (!e.target.value.trim()) {
      if (typeof stopTypingIndicator === "function") {
        stopTypingIndicator();
      }
    } else {
      sendTypingIndicator();
    }
    // IME composition fires an `input` event for every intermediate candidate
    // with isComposing=true. Those strings are not committed text: running the
    // slash / @mention detection on them opens (or retargets) a suggestion
    // popup for a query the user is still composing, and confirming it would
    // insert the wrong command or mention. The keydown handler already guards
    // composition; wait for compositionend (whose final input has
    // isComposing=false) to drive autocomplete.
    if (e.isComposing) return;
    // Both suggestion popups share the composer input as their combobox and
    // both write role=combobox, aria-expanded, aria-controls and
    // aria-activedescendant to it. Drive exactly one of them per keystroke so
    // the idle popup cannot overwrite the state of the popup that is actually
    // visible: a leading "/" and a leading "@" are mutually exclusive query
    // forms, so hide the idle popup before the active one opens.
    const slashValue = e.target.value;
    if (/^\/\S*$/.test(slashValue)) {
      window.MentionAutocomplete?.hide();
      SlashCommands.show(slashValue, e.target);
    } else {
      SlashCommands.hide();
      window.handleMentionInput(e.target);
    }
  });



  // === Slash Command Autocomplete ===

  // Pending deferred dismissal for both suggestion popups (the blur handler
  // below). Declared above SlashCommands so hide() can cancel it: a channel
  // switch dismisses the popups directly, and a blur timer armed in the
  // outgoing channel must not fire later and close a popup reopened in the
  // incoming one -- the rail path's refocus cancels it, but a background
  // switch (deep link, popstate, auto-select) never blurs/focuses at all.
  // One handle, cleared before every re-arm, so a second blur can never
  // orphan a timer nobody can cancel.
  let suggestionBlurTimer = null;
  function cancelSuggestionBlurTimer() {
    if (suggestionBlurTimer !== null) {
      clearTimeout(suggestionBlurTimer);
      suggestionBlurTimer = null;
    }
  }

  const SlashCommands = {
    commands: SLASH_COMMANDS,
    isVisible: false,
    selectedIndex: -1,
    results: [],

    getFiltered(input) {
      return filterSlashCommands(input, this.commands);
    },

    show(input, inputEl) {
      const state = getSlashPopupState(input, this.commands);
      if (state.mode === SLASH_MODES.HIDDEN) { this.hide(); return; }

      this.results = state.results;
// The filter caps mounted rows; keep the real match count so each option
// can announce its position in the full result set.
this.resultTotal = filterSlashCommands(input, this.commands, Infinity).length;
this.input = inputEl;

      let menu = document.getElementById('slash-command-menu');
      if (!menu) {
        menu = document.createElement('div');
        menu.id = 'slash-command-menu';
        menu.className = 'autocomplete-menu slash-command-menu';
        inputEl.parentElement.appendChild(menu);
      }
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', 'Slash commands');

      // Focus stays in the composer while the list is open, so the input owns
      // the combobox role and drives the associated listbox (same contract as
      // the @mention autocomplete).
      inputEl.setAttribute('role', 'combobox');
      inputEl.setAttribute('aria-autocomplete', 'list');
      inputEl.setAttribute('aria-controls', menu.id);

      // An unmatched query shows an informational row but no selectable rows,
      // so leave the suggestion list keyboard-inactive: Enter / arrow keys
      // must still reach the composer (same as the mention popup's empty
      // state). This keeps command-execution behaviour unchanged.
      const isEmpty = state.mode === SLASH_MODES.EMPTY;
      this.isVisible = !isEmpty;
      this.selectedIndex = isEmpty ? -1 : 0;
      inputEl.setAttribute('aria-expanded', isEmpty ? 'false' : 'true');

      if (isEmpty) {
        menu.innerHTML = '<div class="slash-command-empty" role="status">' +
          window.escapeHtml('No commands found') + '</div>';
      } else {
        menu.innerHTML = this.results.map((cmd, i) =>
          '<div class="autocomplete-item' + (i === 0 ? ' selected' : '') + '"' +
            ' id="slash-command-option-' + i + '"' +
            ' role="option"' +
' aria-setsize="' + (Number(SlashCommands.resultTotal) || SlashCommands.results.length) + '"' +
' aria-posinset="' + (i + 1) + '"' +
' aria-selected="' + (i === 0 ? 'true' : 'false') + '"' +
            ' data-index="' + i + '">' +
            '<span class="slash-command-name">' + window.escapeHtml(cmd.name) + '</span>' +
            '<span class="slash-command-desc">' + window.escapeHtml(cmd.description) + '</span>' +
          '</div>'
        ).join('');
      }

      menu.style.position = 'absolute';
      menu.style.bottom = '100%';
      menu.style.left = '0';
      menu.style.right = '0';
      menu.style.marginBottom = '4px';
      menu.classList.remove('hidden');

      if (!isEmpty) {
        menu.querySelectorAll('.autocomplete-item').forEach(function(item) {
          item.addEventListener('click', function() {
            var idx = parseInt(this.dataset.index);
            SlashCommands.confirmSelection(inputEl, idx);
          });
          // Hover and click must agree on the target row: moving the
          // keyboard selection to the hovered row keeps aria-selected /
          // aria-activedescendant (and Enter/Tab confirmation) in step with
          // the row under the cursor, instead of leaving them on the stale
          // arrow-key row while :hover styling alone implies otherwise.
          // Mirrors the @mention popup's mouseenter handling.
          item.addEventListener('mouseenter', function() {
            SlashCommands.selectedIndex = parseInt(this.dataset.index);
            SlashCommands.updateSelection();
          });
        });
      }
      this.updateSelection();
    },

    hide() {
      cancelSuggestionBlurTimer();
      this.isVisible = false;
this.selectedIndex = -1;
this.results = [];
this.resultTotal = 0;
      const input = this.input;
      if (input) {
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
      }
      var menu = document.getElementById('slash-command-menu');
      if (menu) menu.classList.add('hidden');
    },

    selectNext() {
      if (this.results.length === 0) return;
      this.selectedIndex = (this.selectedIndex + 1) % this.results.length;
      this.updateSelection();
    },

    selectPrev() {
      if (this.results.length === 0) return;
      this.selectedIndex = (this.selectedIndex - 1 + this.results.length) % this.results.length;
      this.updateSelection();
    },

    updateSelection() {
      var menu = document.getElementById('slash-command-menu');
      if (!menu) return;
      const rows = [...menu.querySelectorAll('.autocomplete-item')];
      rows.forEach(function(item) {
        const isSelected = Number(item.dataset.index) === SlashCommands.selectedIndex;
        item.classList.toggle('selected', isSelected);
        item.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      });
      // The combobox's active descendant follows the highlight (hover or arrow
      // key). With no selectable rows, announce no active option.
      const input = this.input;
      if (!input) return;
      const active = rows.find(item => Number(item.dataset.index) === this.selectedIndex);
      if (this.results.length > 0 && active) {
        input.setAttribute('aria-activedescendant', active.id);
        // Follow the highlight with the scroll position, but leave focus in
        // the composer input. `nearest` avoids a page jump on arrow-repeat.
        if (typeof active.scrollIntoView === 'function') {
          active.scrollIntoView({ block: 'nearest' });
        }
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    },

    hasSelection() { return this.selectedIndex >= 0 && this.selectedIndex < this.results.length; },

    confirmSelection(inputEl, index) {
      var idx = (index !== undefined && index !== null) ? index : this.selectedIndex;
      if (idx < 0 || idx >= this.results.length) return;
      var cmd = this.results[idx];
      this.hide();

      if (cmd.name === '/poll') {
        document.getElementById('create-poll-btn')?.click();
        inputEl.value = '';
        return;
      }
      if (cmd.name === '/snippets') {
        // The snippet manager owns insertion; it closes itself after inserting.
        window.PlexiFeatures?.showSnippetsModal?.();
        inputEl.value = '';
        return;
      }
      if (cmd.name === '/help') {
        var helpMsg = 'Available commands:\n' +
          SlashCommands.commands.map(function(c) { return '  ' + c.name + ' - ' + c.description; }).join('\n');
        window.showToast(helpMsg, 'info');
        inputEl.value = '';
        return;
      }
      if (cmd.name === '/request-bot') {
        if (AppState.currentServer) {
          window.openServerSettings(AppState.currentServer);
          var botTab = document.querySelector('[data-tab="bots"]');
          if (botTab) botTab.click();
        } else {
          window.showToast('You must be in a server to use this command', 'warning');
        }
        inputEl.value = '';
        return;
      }

      inputEl.value = cmd.name + ' ';
      inputEl.focus();
    },

    executeCommand(input) {
      var parts = input.split(' ');
      var cmdName = parts[0].toLowerCase();
      var cmd = this.commands.find(function(c) { return c.name === cmdName; });
      if (!cmd) return false;

      if (cmd.name === '/shrug') return '¯\\_(ツ)_/¯';
      if (cmd.name === '/tableflip') return '(╯°□°)╯︵ ┻━┻';
      if (cmd.name === '/unflip') return '┬─┬ノ( º□ºノ)';
      return false;
    }
  };

  // selectChannel swaps the shared textarea on a channel change and must
  // dismiss this popup too (it already hides MentionAutocomplete); without
  // this bridge the slash list, its results and aria-expanded survive into
  // the incoming channel, where Enter could confirm an outgoing suggestion.
  window.SlashCommands = SlashCommands;

  // Add slash command menu CSS. The selected row paints --accent with the
  // canonical on-accent ink (--color-primary-contrast): literal white sat
  // at 1.71:1-2.76:1 on that fill across themes, below AA for the .95em
  // command name. The bar fallback is #000 for the same reason.
  var style = document.createElement('style');
  style.textContent = '.slash-command-menu { position: absolute; bottom: 100%; left: 0; right: 0; background: var(--surface-2); border: 1px solid var(--border-color); border-radius: 8px; max-height: min(240px, calc(100vh - 16px)); max-height: min(240px, calc(100dvh - 16px)); overflow-y: auto; z-index: 100; margin-bottom: 4px; } .slash-command-menu .autocomplete-item { display: flex; flex-direction: column; padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border-color); } .slash-command-menu .autocomplete-item:last-child { border: none; } .slash-command-menu .autocomplete-item.selected { background: var(--accent); color: var(--color-primary-contrast); box-shadow: inset 3px 0 0 var(--color-primary-contrast, #000); } .slash-command-menu .slash-command-name { font-weight: 600; font-size: .95em; } .slash-command-menu .slash-command-desc { font-size: .8em; opacity: .7; } .slash-command-menu .slash-command-empty { padding: 12px 16px; color: var(--text-muted); font-size: .8125rem; text-align: center; }';
  document.head.appendChild(style);

  messageInput?.addEventListener("keydown", (e) => {
    // Enter during an IME composition commits the candidate (Japanese, Chinese,
    // Korean, macOS accents, ...); it must not also send the message or confirm
    // an autocomplete row. keyCode 229 covers browsers that report IME
    // processing without setting isComposing.
    if (e.isComposing || e.keyCode === 229) return;
    // Handle slash command autocomplete navigation
    if (SlashCommands.isVisible) {
      if (e.key === "ArrowDown") { e.preventDefault(); SlashCommands.selectNext(); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); SlashCommands.selectPrev(); return; }
      if (e.key === "Tab" || e.key === "Enter") {
        if (SlashCommands.hasSelection()) { e.preventDefault(); SlashCommands.confirmSelection(messageInput); return; }
      }
      if (e.key === "Escape") { SlashCommands.hide(); return; }
    }
    // Handle mention autocomplete navigation
    if (MentionAutocomplete.isVisible) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        MentionAutocomplete.selectNext();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        MentionAutocomplete.selectPrev();
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        if (MentionAutocomplete.hasSelection()) {
          e.preventDefault();
          MentionAutocomplete.confirmSelection(messageInput);
          return;
        }
      }
      if (e.key === "Escape") {
        MentionAutocomplete.hide();
        return;
      }
    }

    // Enter sends, Shift+Enter inserts a newline (Slack-style composer)
    if (e.key === "Enter" && !e.shiftKey) {
      if (SlashCommands.isVisible || MentionAutocomplete.isVisible) return;
      e.preventDefault();
      if (messageForm) messageForm.requestSubmit();
      return;
    }

    if (e.key === "Escape") {
      // The slash popup's empty state intentionally keeps isVisible=false so
      // Enter/arrows still reach the composer, but it does render a visible
      // "No commands found" row. Close that row here; hide() is idempotent and
      // the isVisible branch above already returned for the active list.
      SlashCommands.hide();
      // The mention popup's "No users found" state keeps isVisible=false while
      // its dropdown is displayed, so the active-list branch above already
      // returned and cannot close it. Hide it here too; hide() is idempotent
      // when the popup is already closed.
      MentionAutocomplete.hide();
      if (AppState.editingMessage) {
        // Route through the single teardown path: it also drops the edit
        // indicator, removes the form's `editing` class and restores focus.
        if (typeof window.cancelEdit === "function") window.cancelEdit();
        else {
          AppState.editingMessage = null;
          delete messageInput.dataset.editId;
          messageInput.value = "";
        }
        resizeComposer();
      }
      if (AppState.replyingTo) {
        window.clearReplyTo();
      }
    }
  });

  // Dismiss both suggestion lists when the composer loses focus. Without this
  // an autocomplete left open keeps isVisible=true, so returning to the input
  // and pressing Enter/Tab confirms a stale suggestion instead of sending the
  // message. The hide is deferred briefly because clicking a suggestion row
  // blurs the textarea before the row's click handler runs; a refocus before
  // the timer fires cancels the pending dismissal.
  messageInput?.addEventListener("blur", () => {
    cancelSuggestionBlurTimer();
    suggestionBlurTimer = setTimeout(() => {
      SlashCommands.hide();
      MentionAutocomplete.hide();
      suggestionBlurTimer = null;
    }, 150);
  });
  messageInput?.addEventListener("focus", () => {
    cancelSuggestionBlurTimer();
  });

  // Handle paste events for attachments
  messageInput?.addEventListener("paste", (e) => {
    const clipboard = e.clipboardData || e.originalEvent?.clipboardData;
    if (!clipboard) return;
    const items = clipboard.items || [];
    let filesFound = false;

    for (const item of items) {
      if (item.kind === "file") {
        let file = item.getAsFile();
        if (file) {
          filesFound = true;

          if (!AppState.currentChannel) {
            window.showToast("Select a channel first", "error");
            continue;
          }

          // Improve generic name for pasted images
          if (file.name === "image.png" || !file.name) {
            const now = new Date();
            const timestamp = `${now.getHours()}${now.getMinutes()}${now.getSeconds()}`;
            const newName = `Pasted_Image_${timestamp}.png`;
            file = new File([file], newName, { type: file.type });
          }

          // Initialize pending attachments array
          if (!AppState.pendingAttachments) {
            AppState.pendingAttachments = [];
          }

          const queueError = queueAttachmentError(file);
          if (queueError) {
            window.showToast(queueError, "error");
            continue;
          }

          // Add to pending attachments
          AppState.pendingAttachments.push(file);
        }
      }
    }

    if (filesFound) {
      // The file is queued as an attachment; suppress the native paste so a
      // text/plain companion payload on the same clipboard is not inserted
      // into the composer behind the user's back.
      e.preventDefault();
      renderAttachmentPreviews();
    }
  });

  // === Drag-and-drop attachments ===
  // Dropping a file on the composer used to fall through to the browser,
  // which navigates away from the app and loses the draft -- or was claimed
  // by the suite's document-level Stash dropzone, which told the user to
  // "Open Stash" even though the drop landed on the message composer. The
  // composer is itself a file target: route file drags through the same
  // queue guard as paste and file-pick, keep text drags native, and stop the
  // document-level handlers from also claiming the files.
  const composerDropTarget =
    document.getElementById("message-input-container") || messageInput;

  function eventCarriesFiles(event) {
    const transfer = event.dataTransfer;
    if (!transfer) return false;
    if (transfer.types && Array.from(transfer.types).includes("Files")) return true;
    if (transfer.files && transfer.files.length) return true;
    return Boolean(
      transfer.items &&
        Array.from(transfer.items).some((item) => item && item.kind === "file"),
    );
  }

  function setDropActive(active) {
    composerDropTarget?.classList?.toggle?.("drag-over", active);
  }

  composerDropTarget?.addEventListener("dragover", (e) => {
    if (!eventCarriesFiles(e)) return;
    // Required both to receive `drop` and to stop the browser opening the file.
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    setDropActive(true);
  });

  composerDropTarget?.addEventListener("dragleave", (e) => {
    // dragleave fires for every nested element the pointer crosses; only the
    // exit from the composer itself ends the drop state.
    if (e.relatedTarget && composerDropTarget.contains?.(e.relatedTarget)) return;
    setDropActive(false);
  });

  composerDropTarget?.addEventListener("drop", (e) => {
    setDropActive(false);
    if (!eventCarriesFiles(e)) return;
    e.preventDefault();
    // The suite's document-level dropzones also listen for file drops; the
    // files that land on the composer belong to its attachment queue.
    e.stopPropagation();
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) {
      window.showToast("No files to attach", "error");
      return;
    }
    if (!AppState.currentChannel) {
      window.showToast("Select a channel first", "error");
      return;
    }
    if (!AppState.pendingAttachments) AppState.pendingAttachments = [];
    let queued = 0;
    for (const file of files) {
      const queueError = queueAttachmentError(file);
      if (queueError) {
        window.showToast(queueError, "error");
        continue;
      }
      AppState.pendingAttachments.push(file);
      queued += 1;
    }
    if (queued > 0) renderAttachmentPreviews();
  });

  // === Composer formatting toolbar (Markdown-first, Slack-style) ===
  const composerFmtButtons = document.querySelectorAll(".composer .fmt-btn");

  // setRangeText() (and the selection writes around it) fires no `input`
  // event, so the auto-growing textarea and the character-limit counter keep
  // describing the value from before the insert until the next keystroke.
  // Request a remeasure through the same `composer:resize` channel that draft
  // restore and edit start use; resizeComposer() and composer-limit.js both
  // listen for it. Resolve Event from the input's own realm so the constructor
  // matches the element in tests and non-browser hosts.
  const requestComposerResize = (input) => {
    const view = input?.ownerDocument?.defaultView;
    const EventCtor = view?.Event || (typeof Event !== "undefined" ? Event : null);
    if (EventCtor) input.dispatchEvent(new EventCtor("composer:resize"));
  };

  composerFmtButtons.forEach((btn) => {
    // On mouse, prevent the button from stealing focus from the textarea
    // so the caret/selection stays put (desktop).  We deliberately do
    // NOT preventDefault on touch — that would suppress the synthesized
    // click and break the button on mobile.  We re-focus below instead.
    btn.addEventListener("mousedown", (e) => {
      if (messageInput && e.cancelable) e.preventDefault();
    });

    btn.addEventListener("click", () => {
      const input = messageInput;
      if (!input) return;
      const fmt = btn.dataset.fmt;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const selected = input.value.slice(start, end);
      let before, after, placeholder;

      switch (fmt) {
        case "bold":
          before = after = "**";
          placeholder = "bold text";
          break;
        case "italic":
          before = after = "*";
          placeholder = "italic text";
          break;
        case "strike":
          before = after = "~~";
          placeholder = "strikethrough";
          break;
        case "code":
          before = "```\n";
          after = "\n```";
          placeholder = "code";
          break;
        case "link": {
          let url = null;
          try {
            if (typeof window.prompt === "function") url = window.prompt("Link URL:", "https://");
          } catch {
            url = null;
          }
          const label = selected || "link text";
          if (url === null || url === "") {
            // prompt() is unreliable/blocked on many mobile browsers —
            // fall back to inserting a placeholder link with the URL
            // pre-selected so the user can type over it.
            const insertion = `[${label}](https://)`;
            input.focus();
            input.setRangeText(insertion, start, end, "end");
            const urlStart = start + label.length + 3;
            input.setSelectionRange(urlStart, urlStart + "https://".length);
            requestComposerResize(input);
            return;
          }
          input.focus();
          input.setRangeText(`[${label}](${url})`, start, end, "end");
          requestComposerResize(input);
          return;
        }
        case "ol":
        case "ul": {
          const lines = (selected || "item").split("\n");
          const marker = fmt === "ol" ? (i) => `${i + 1}. ` : () => "- ";
          const prefixed = lines
            .map((l, i) => marker(i) + (l || "item"))
            .join("\n");
          input.focus();
          input.setRangeText(prefixed, start, end, "end");
          requestComposerResize(input);
          return;
        }
        default:
          return;
      }

      const text = selected || placeholder;

      // Toggle the inline formats off instead of nesting another pair: a
      // second click (or a click on text that already carries the markers)
      // removes them. `code` has asymmetric fences, so only markers that
      // wrap symmetrically participate. A marker must be an exact run:
      // italic must not eat one star of bold's `**`.
      if (before === after) {
        const marker = before;
        const char = marker[0];
        const isExactMarker = (value, from, to) =>
          from >= 0 &&
          to <= value.length &&
          value.slice(from, to) === marker &&
          value[from - 1] !== char &&
          value[to] !== char;
        const value = input.value;
        const outerWrapped =
          isExactMarker(value, start - marker.length, start) &&
          isExactMarker(value, end, end + marker.length);
        const innerWrapped =
          selected.length >= marker.length * 2 &&
          isExactMarker(selected, 0, marker.length) &&
          isExactMarker(
            selected,
            selected.length - marker.length,
            selected.length,
          );
        if (outerWrapped || innerWrapped) {
          const from = outerWrapped ? start - marker.length : start;
          const to = outerWrapped ? end + marker.length : end;
          const inner = outerWrapped
            ? selected
            : selected.slice(marker.length, selected.length - marker.length);
          input.focus();
          input.setRangeText(inner, from, to, "end");
          input.setSelectionRange(from, from + inner.length);
          requestComposerResize(input);
          return;
        }
      }

      input.focus();
      input.setRangeText(before + text + after, start, end, "end");
      // Select the inner text so the user can type over it
      const selStart = start + before.length;
      const selEnd = selStart + text.length;
      input.setSelectionRange(selStart, selEnd);
      requestComposerResize(input);
    });
  });

  // Final flush for programmatic composer changes (formatting toolbar, slash
  // commands, emoji picker) that never emit an `input` event.
  if (typeof window !== "undefined") {
    window.addEventListener?.("pagehide", persistCurrentDraft);
  }

  wireInviteCopy(
    document.getElementById("copy-invite-btn"),
    document.getElementById("invite-link"),
  );

}
