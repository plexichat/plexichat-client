// Bootstrap failure reporting and the HTTP (non-HTTPS) warning.

import {
} from '../suite/shared/navigation.js';
import { closeModal, openModal } from '../ui/modal.js';


// sessionStorage can be refused (private mode, policy). A throw here aborted
// the bootstrap warning before it could be drawn or dismissed.
function readSession(key) {
    try {
        return sessionStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeSession(key, value) {
    try {
        sessionStorage.setItem(key, String(value));
    } catch {
        // Session-only preference; persistence is best-effort.
    }
}

export function showBootstrapError() {
  const mainContent = document.querySelector(".main-content");
  if (!mainContent || document.getElementById("app-bootstrap-error")) return;

  // Tears down any mounted Suite shell before replacing the chat surface so a
  // half-open Suite UI does not linger under the error state.
  if (typeof closeSuiteShell === "function") {
    try {
      window.closeSuiteShell(false);
    } catch (err) {
      console.error("Failed to close Suite shell on bootstrap error:", err);
    }
  }

  const state = document.createElement("section");
  state.id = "app-bootstrap-error";
  state.className = "empty-state app-bootstrap-error";
  state.setAttribute("role", "alert");

  const heading = document.createElement("h2");
  heading.textContent = "Plexichat could not finish loading";
  const message = document.createElement("p");
  message.textContent = "Check your connection and try again. Your session has not been changed.";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "btn btn-primary";
  retry.textContent = "Retry";
  retry.addEventListener("click", () => window.location.reload());

  state.append(heading, message, retry);
  mainContent.replaceChildren(state);
}

/**
 * Check if the connection is using HTTP and show a warning
 */
export function checkHttpConnection() {
  // Skip warning for localhost (development)
  const isLocalhost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "::1";

  // Check if already dismissed this session
  const dismissed = readSession("http-warning-dismissed");

  if (window.location.protocol === "http:" && !isLocalhost && !dismissed) {
    showHttpWarningModal();
  }
}

export function showHttpWarningModal() {
  const modal = document.createElement("div");
  modal.id = "http-warning-modal";
  modal.className = "modal";
  // Acknowledgement is mandatory, so Escape must not dismiss the warning;
  // data-persistent keeps it open while still allowing the shared Tab trap.
  modal.setAttribute("data-persistent", "true");
  modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content modal-warning modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="http-warning-title">
            <div class="modal-header">
                <h2 id="http-warning-title"><i class="ph ph-warning"></i> Insecure Connection</h2>
            </div>
            <div class="modal-body">
                <p class="http-warning-title">You are connected using HTTP</p>
                <p class="http-warning-danger">This means that all your data is sent UNENCRYPTED</p>
                <ul class="http-warning-list">
                    <li>Your messages can be read by others on the network</li>
                    <li>Your login credentials may be intercepted</li>
                    <li>Voice and video features will not work</li>
                </ul>
                <p class="http-warning-recommendation">For secure communication, please use HTTPS.</p>
            </div>
            <div class="modal-actions">
                <button class="btn btn-secondary" id="http-warning-continue">Continue Anyway</button>
            </div>
        </div>
    `;
  document.body.appendChild(modal);

  modal
    .querySelector("#http-warning-continue")
    .addEventListener("click", () => {
      writeSession("http-warning-dismissed", "true");
      // Close through the shared stack: it clears the inert state applied to
      // the rest of the page and restores focus to whatever opened the warning.
      closeModal(modal.id);
    });

  openModal(modal.id);
}

