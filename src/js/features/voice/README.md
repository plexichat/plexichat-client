# Voice Features

This subdirectory contains voice-related functionality split into two modules:

## index.js
Voice recorder UI and recording logic:
- `showVoiceRecorder()` - Toggle voice recording panel, start/stop recording
- `_stopVoiceRecording(cancel)` - Stop recording, optionally discard
- `_sendVoiceRecording()` - Encode and send recorded audio as voice message

## controls.js
Voice control buttons in user panel:
- `wireVoiceControls()` - Initialize mic mute, deafen, and tools menu buttons

These are separated because `wireVoiceControls` is a standalone initialization function called from the main app entry point, while the voice recorder is part of the `PlexiFeatures` object.