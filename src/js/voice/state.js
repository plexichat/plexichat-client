// Voice state and the method groups merged onto VoiceManager by voice.js.
// Connection, stream and session state.
export function createVoiceState() {
    return {
peerConnections: new Map(),

remoteStreams: new Map(),

localStream: null,

localVideoStream: null,

screenStream: null,

currentChannelId: null,

// Transient UI state for the async portion of a join (ICE fetch + mic prompt).
// Kept separate from currentChannelId so a join that has not been accepted yet
// can show immediate feedback without making voice frames think we are in the
// channel.
_joinInProgress: false,

_joiningChannelId: null,

// Set by leaveChannel() while a join is still in flight (the panel and its
// Disconnect button are already visible then, but currentChannelId is not
// set until the mic prompt resolves). The join checks this after every
// await and aborts instead of entering the channel the user just left.
_joinCancelRequested: false,

// Same transient-busy role for the camera toggle: toggleVideo() awaits the
// camera permission prompt, so without this a second click stacked a second
// getUserMedia and the first stream leaked (overwritten, never stopped).
_videoToggleInProgress: false,

// Same transient-busy role for the screen-share toggle: toggleScreenShare()
// awaits the getDisplayMedia picker, so a second click used to stack a
// second capture and leak the first screenStream (overwritten, never stopped).
_screenToggleInProgress: false,

// Bumped by _cleanup() whenever a voice session is torn down (leave,
// watchdog timeout, failed join). Media toggles capture this before their
// permission-prompt await and compare after it resolves: a leave during
// the prompt bumps the generation, so the just-acquired stream is stopped
// instead of resurrecting camera/screen capture in a session the user
// already left (leaving and rejoining the same channel must not revive it).
_sessionGeneration: 0,

isMuted: false,

isDeafened: false,

isVideoEnabled: false,

isScreenSharing: false,

isSpeaking: false,

_recordingActive: false,

_consented: false,

_pttMode: false,

_pttKey: 'KeyV',

_contextMenuBindTimer: null,

_speakingDetectionEnabled: true,

_connectionStatsInterval: null,

_turnRefreshTimer: null,

_peerReconnectAttempts: new Map(),

_peerAudioElements: new Map(),

_connectionQuality: new Map(),

// Remote speaking flags, keyed by peer id. Speaking frames are
// edge-triggered, so the flag must live in the model: a participant-strip
// rebuild (peer join/leave, local mute/PTT signature change) recreates the
// rows from templates and would otherwise wipe a mid-utterance speaker's
// indicator until their next speaking edge. Bounded in
// handleSpeakingUpdate; entries are dropped on peer removal and cleanup.
_remoteSpeaking: new Map(),

_videoLayoutGrid: true,

_sfuSession: null,

_sfuRemoteStreams: new Map(),

iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' }
    ],

iceServersFetched: false,

VOICE_CONNECT_TIMEOUT_MS: 15000,

_connectWatchdog: null,

peers: new Set(),

// Memo for the participant strip: a single bounded render signature and the
// container it was rendered into (see _updateVoiceParticipants in media.js).
_participantRenderSignature: null,

_participantRenderContainer: null,

audioContext: null,

analyser: null,

speakingThreshold: 0.01,

speakingCheckInterval: null,

OPCODES: {
        VOICE_STATE_UPDATE: 4,
        VOICE_CONNECT: 20,
        VOICE_DISCONNECT: 21,
        VOICE_SDP_OFFER: 22,
        VOICE_SDP_ANSWER: 23,
        VOICE_ICE_CANDIDATE: 24,
        VOICE_SPEAKING: 25,
        VOICE_QUALITY: 26
    }
    };
}
