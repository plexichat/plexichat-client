/**
 * Lazy QR adapters for the friends "Add friend" modal.
 *
 * friends/index.js used to import ./qr.js statically, which pulled the ~250 KB
 * jsQR decoder onto every chat load. The camera scanner and "My QR Code"
 * panel are reached only through the rarely-opened Add friend modal, so the
 * decoder now lives behind one cached dynamic import. The call sites keep the
 * same synchronous QRScanner / generateFriendQRCode names; the chunk is
 * fetched only when a QR action is actually requested.
 */

let pending = null;
let ready = null;

function loadQR() {
    if (!pending) {
        pending = import('./qr.js')
            .then((module) => {
                ready = module;
                return module;
            })
            .catch((error) => {
                pending = null; // retry after a transient chunk-load failure
                throw error;
            });
    }
    return pending;
}

// QRScanner.stop() runs on every unrelated tab activation and on modal close.
// Before the chunk is loaded there is no camera stream to tear down, so stay a
// no-op instead of fetching the decoder just to stop nothing.
const QRScanner = {
    start(...args) {
        return loadQR().then((m) => m.QRScanner.start(...args));
    },
    stop() {
        return ready ? ready.QRScanner.stop() : undefined;
    },
    scan() {
        return ready ? ready.QRScanner.scan() : undefined;
    },
    handleQRCode(...args) {
        return ready ? ready.QRScanner.handleQRCode(...args) : undefined;
    },
};

function generateFriendQRCode(...args) {
    return loadQR().then((m) => m.generateFriendQRCode(...args));
}

export { QRScanner, generateFriendQRCode, loadQR };
