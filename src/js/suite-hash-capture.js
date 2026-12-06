// Capture Suite deep links before deferred module bootstrap can normalize the
// chat URL or replace the initial history entry.
//
// The hash is the attacker-controlled part of the URL, and this value is
// published globally for the deferred route parsers to consume. Bound its
// length and strip control characters so a crafted URL cannot seed the global
// with an unbounded string or smuggle a value past a downstream parser.
(function () {
    var MAX_INITIAL_HASH_LENGTH = 2048;
    // Char-code checks avoid a `no-control-regex` lint error while still
    // removing anything the URL parser could strip to smuggle a scheme.
    function stripControlChars(value) {
        var out = '';
        for (var i = 0; i < value.length; i += 1) {
            var code = value.charCodeAt(i);
            if (code >= 0x20 && code !== 0x7f) out += value.charAt(i);
        }
        return out;
    }
    if (typeof window === 'undefined') return;
    var raw = '';
    if (window.location && typeof window.location.hash === 'string') {
        raw = window.location.hash;
    }
    window.PLEXISUITE_INITIAL_HASH = stripControlChars(raw)
        .slice(0, MAX_INITIAL_HASH_LENGTH);
})();
