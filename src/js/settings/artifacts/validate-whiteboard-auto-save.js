// Pure validator for the Whiteboard "Auto-save interval (seconds)" input.
//
// The settings form advertises a 3-120 second range (see src/settings.html),
// but the change handler used to sync the raw `autoSave.value` straight to
// cloud settings: out-of-range, fractional, blank or non-numeric input was
// persisted with no inline feedback. Keeping the parsing here in one pure
// function lets the form explain what is wrong instead of guessing what the
// user meant, and keeps no state that could leak across account switches.
export const WHITEBOARD_AUTOSAVE_MIN = 3;
export const WHITEBOARD_AUTOSAVE_MAX = 120;
export const WHITEBOARD_AUTOSAVE_ERROR =
  'Auto-save interval must be a whole number of seconds between 3 and 120.';

export function validateWhiteboardAutoSave(rawValue) {
  const raw = String(rawValue ?? '').trim();
  const value = Number(raw);
  if (raw === '' || !/^\d+$/.test(raw) || !Number.isInteger(value) ||
      value < WHITEBOARD_AUTOSAVE_MIN || value > WHITEBOARD_AUTOSAVE_MAX) {
    return { ok: false, value: null, error: WHITEBOARD_AUTOSAVE_ERROR };
  }
  return { ok: true, value, error: '' };
}
