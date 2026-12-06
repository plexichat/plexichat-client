// Poll composer defaults and the global poll-composer opener.

import {
} from '../suite/shared/navigation.js';


export function resetPollComposerDefaults() {
  const pollOptionsList = document.getElementById("poll-options");
  if (pollOptionsList) {
    pollOptionsList.innerHTML = "";
    for (let i = 0; i < 2; i += 1) {
      const row = document.createElement("div");
      row.className = "poll-option-row";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "form-input poll-option-input";
      input.maxLength = 120;
      input.placeholder = `Option ${i + 1}`;
      input.setAttribute("aria-label", `Poll option ${i + 1}`);
      row.appendChild(input);
      pollOptionsList.appendChild(row);
    }
  }

  const pollError = document.getElementById("create-poll-error");
  if (pollError) pollError.textContent = "";

  const pollQuestion = document.getElementById("poll-question");
  if (pollQuestion) pollQuestion.value = "";

  const pollMessage = document.getElementById("poll-message");
  if (pollMessage) pollMessage.value = "";
}

export function openPollComposerGlobal() {
  if (!window.AppState?.currentChannel) {
    if (typeof window.showToast === "function")
      window.showToast("Select a channel first", "error");
    return;
  }
  resetPollComposerDefaults();
  if (typeof window.openModal === "function")
    window.openModal("create-poll-modal");
}

