// Extracted verbatim from plexiscript.js (lines 1701-1730)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { runCodeSandboxed, isRunnableInBrowser } from "../plexiscript/runtime.js";
import { pushHistory, navigateHistory } from "../plexiscript/history.js";

export function createRepl(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const state = ctx.state;
  function appendTerminalLine(...a) { return ctx.appendTerminalLine(...a); }

  // ---- Terminal REPL -----------------------------------------------------

  function isStatementExpression(text) {
    return /^(var|let|const|function|if|for|while|do|switch|return|throw|try|class|import|export)\b/.test(text);
  }

  function onTerminalInputKeydown(e) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      var result = navigateHistory(state.replHistory || [], state.replCursor, e.key === "ArrowUp" ? "up" : "down");
      if (!result.value && result.index === 0) return;
      e.preventDefault();
      state.replCursor = result.index;
      e.target.value = result.value;
      return;
    }
    if (e.key !== "Enter") return;
    var input = e.target;
    var expr = String(input.value || "").trim();
    if (!expr) return;
    state.replHistory = pushHistory(state.replHistory || [], expr);
    state.replCursor = state.replHistory.length;
    input.value = "";
    appendTerminalLine("> " + expr, "cmd");
    if (!isRunnableInBrowser(state.language)) {
      appendTerminalLine("The in-browser REPL evaluates JavaScript expressions only.", "error");
      return;
    }
    var source = expr;
    if (!isStatementExpression(expr)) {
      source = "var __repl = (" + expr + ");\nif (__repl !== undefined) console.log(__repl);";
    }
    runCodeSandboxed(source, {
      onEvent: function (ev) {
        if (!ev || ev.type === "done") return;
        appendTerminalLine(ev.message || "", ev.type === "error" || ev.type === "stderr" ? "error" : "log");
      },
    });
  }



  return {
    isStatementExpression,
    onTerminalInputKeydown,
  };
}
