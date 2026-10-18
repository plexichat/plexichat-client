# Voice features

Record and send voice messages, and manage microphone state from the user panel.

This module provides two entry points: `index.js` for recording and sending voice messages, and `controls.js` for microphone, deafen, and tools-menu controls.

## Recorder panel (`index.js`)

`index.js` creates and manages the `voice-recorder-panel` element and handles audio capture with `MediaRecorder`.

| Function | Description | Details |
|---|---|---|
| `showVoiceRecorder()` | Toggles the recorder panel | Creates `voice-recorder-panel` if needed, requests microphone access with `navigator.mediaDevices.getUserMedia({ audio: true })`, starts `MediaRecorder`, shows a timer, and enables the Send button. If already recording, stops recording and sends the audio. |
| `_stopVoiceRecording(cancel)` | Stops the current recording | Clears the timer interval, hides the panel, discards buffered chunks when `cancel` is `true`, and stops all media tracks. Returns a `Promise` that resolves when the recorder stops. |
| `_sendVoiceRecording()` | Uploads the recording | Validates that a channel is selected, rejects audio larger than 3.75 MB (approximately 2 minutes), and uploads the raw `audio/webm` `Blob` through the multipart endpoint via `PlexiAPI.uploadVoiceMessage()`. |

### Flow

1. Call `showVoiceRecorder()`.
2. Grant microphone access when prompted.
3. Monitor the timer, which updates every second.
4. Click **Send** or toggle the recorder again to stop.
5. Handle the success or error toast.

### Limits

* Audio format: `audio/webm` only.
* Maximum size: 3.75 MB.
* Requires a selected channel: `AppState.currentChannel.id` must be set.

## Voice controls (`controls.js`)

Call `wireVoiceControls()` once at application startup to bind user-panel controls.

* Binds `mic-btn` to `VoiceManager.toggleMute()`.
* Binds `deafen-btn` to `VoiceManager.toggleDeafen()`.
* Binds `tools-btn` to toggle `user-tools-menu`.
* Listens for the `voice-state-changed` event and refreshes the UI.

`refreshVoiceUI()` updates the UI as follows:

* Sets the microphone icon to `ph-microphone` or `ph-microphone-slash`.
* Sets the deafen icon to `ph-headphones` or `ph-ear-slash`.
* Sets the button title to `Hold V to speak (PTT)` when `VoiceManager._pttMode` is `true`.

### Accessibility

* Updates `aria-expanded` on the tools button when the menu opens or closes.
* Closes the tools menu when clicking outside the menu.

## Dependencies

* `showToast` from `../utils.js`.
* Globals: `AppState`, `PlexiAPI`, `VoiceManager`.
* Browser API: `navigator.mediaDevices.getUserMedia`.

## Configuration

| Item | Value |
|---|---|
| Gateway WebSocket | `/gateway` (see `gateway.py:261`) |
| Health check | `/api/v1/ready` (see `health.py:18`) |
| API prefix | `/api/v1` (see `config_defaults.py:131`) |
| Server host | `127.0.0.1` (see `config_defaults.py:54`) |
| Voice backend | `aiortc` (see `config_defaults.py:399`) |

Server ports and TLS are configured on the server, not in this module. See `config_defaults.py:599` for the `tls` block.
