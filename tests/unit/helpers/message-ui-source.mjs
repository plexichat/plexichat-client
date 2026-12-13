/**
 * The message UI's source, as one string, for the source-pin tests.
 *
 * `message-ui.js` grew past the 1000-line gate and was split into three
 * modules: the render core stays in message-ui.js, the search modal moved to
 * message-ui-search.js and the PDF/report/readers dialogs to
 * message-ui-dialogs.js. Each of them installs on the same `window.MessageUI`
 * object, so behaviour and call sites are unchanged.
 *
 * The pins in the unit tests are the same ones they always were -- they just
 * have to read the file the code now lives in. Concatenating in install order
 * keeps assertions that look for an import and its call sites working, and
 * keeps the pin honest: the text still has to exist somewhere in the message
 * UI's own code.
 */

import fs from 'node:fs';

const PARTS = ['message-ui', 'message-ui-search', 'message-ui-dialogs'];

export function readMessageUiSource() {
    return PARTS
        .map((name) => fs.readFileSync(
            new URL(`../../../src/js/modules/messages/${name}.js`, import.meta.url),
            'utf8',
        ))
        .join('\n');
}
