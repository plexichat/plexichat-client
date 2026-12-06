// Suite hash capture and the provisional-license banner.

import {
} from '../suite/shared/navigation.js';
import { init } from './init.js';
import { showBootstrapError } from './connection.js';


export function getInitialSuiteHash() {
  if (window.PLEXISUITE_INITIAL_HASH_CONSUMED) return '';
  return window.PLEXISUITE_INITIAL_HASH || window.location.hash;
}

/**
 * Show a prominent, dismissible banner when the server is running on a
 * provisional/test license (used by the CI self-test pipeline). The banner is
 * purely informational and is never displayed for a real license.
 */
export async function showProvisionalLicenseBanner() {
  try {
    const res = await fetch("/api/v1/public/license/info", { credentials: "include" });
    if (!res.ok) return;
    const info = await res.json();
    if (!info || !info.provisional) return;

    const existing = document.getElementById("provisional-license-banner");
    if (existing) return;

    const banner = document.createElement("div");
    banner.id = "provisional-license-banner";
    banner.className = "provisional-license-banner";
    banner.setAttribute("role", "alert");

    const text = document.createElement("span");
    text.className = "provisional-license-banner__text";
    text.textContent = "RUNNING ON PROVISIONAL TEST LICENSE — NOT FOR PRODUCTION USE";

    const close = document.createElement("button");
    close.className = "provisional-license-banner__close";
    close.setAttribute("aria-label", "Dismiss banner");
    close.textContent = "×";
    close.addEventListener("click", () => banner.remove());

    banner.appendChild(text);
    banner.appendChild(close);
    document.body.insertBefore(banner, document.body.firstChild);
    document.body.classList.add("has-provisional-banner");
  } catch {
    // Non-fatal: a missing/blocked endpoint simply means no banner.
  }
}

if (!window.PLEXICHAT_APP_READY) {
  window.PLEXICHAT_APP_READY = true;
  window.PLEXICHAT_APP_BOOTSTRAPPED = false;
  // M4: init() performed bare awaits (API bootstrap, auth check, cached
  // reads) whose rejections surfaced as unhandledrejection, leaving a
  // partially-initialized UI. Route every failure through the same
  // bootstrap-error surface the essentials path uses.
  document.addEventListener("DOMContentLoaded", () => {
    Promise.resolve(init()).catch((err) => {
      console.error("Application bootstrap failed:", err);
      window.PLEXICHAT_APP_BOOTSTRAP_ERROR =
        err?.message || "Application failed to initialize";
      if (typeof showBootstrapError === "function") {
        try {
          showBootstrapError(window.PLEXICHAT_APP_BOOTSTRAP_ERROR);
        } catch {
          // Error surface itself failed; the console entry above is the
          // last resort.
        }
      }
    });
  });
}

// Global error surface. There was no window 'error' or 'unhandledrejection'
// listener anywhere in the client, which is why several failures presented as
// silence rather than as an error: the message-list pagination latch stayed
// engaged forever after one rejected fetch, and a batch of clipboard writes
// reported success while their promises rejected. Both are now caught here.
if (!window.PLEXICHAT_GLOBAL_ERRORS_BOUND) {
  window.PLEXICHAT_GLOBAL_ERRORS_BOUND = true;

  window.addEventListener("error", (event) => {
    console.error("Uncaught error:", event.error || event.message);
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    // Re-thrown control-flow sentinels are not failures worth reporting.
    if (reason && typeof reason === "object" && reason.__silent === true) return;
    console.error("Unhandled promise rejection:", reason);
    const message =
      (reason && (reason.message || reason.error_description)) ||
      (typeof reason === "string" ? reason : null);
    if (message && typeof window.showToast === "function") {
      try {
        window.showToast(`Something went wrong: ${message}`, "error");
      } catch {
        // The toast surface may itself be the thing that is broken.
      }
    }
  });
}

// Global typing shims to prevent ReferenceError from breaking UI wiring.
if (typeof window.sendTypingIndicator !== "function") {
  window.sendTypingIndicator = function sendTypingIndicatorShim() {
    if (
      window.MessageState &&
      typeof window.MessageState.sendTypingIndicator === "function"
    ) {
      window.MessageState.sendTypingIndicator();
    }
  };
}
if (typeof window.stopTypingIndicator !== "function") {
  window.stopTypingIndicator = function stopTypingIndicatorShim() {
    if (
      window.MessageState &&
      typeof window.MessageState.stopTypingIndicator === "function"
    ) {
      window.MessageState.stopTypingIndicator();
    }
  };
}

