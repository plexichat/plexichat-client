/**
 * Node preload: registers the resolve hooks needed to run the headless Univer
 * formula benchmark under plain Node ESM.
 *
 * Why: @univerjs/sheets pulls in @univerjs/engine-render, which does
 * `import { parse } from 'opentype.js'`. Node resolves that bare specifier to
 * the package's CJS `main` (dist/opentype.js), whose UMD bundle defeats
 * cjs-module-lexer, so the named `parse` export is never detected and the
 * import throws. The package also ships a real ESM build (dist/opentype.mjs)
 * that exports `parse`; the hook redirects the specifier to it.
 *
 * Usage: node --import ./scripts/shims/register-hooks.mjs scripts/bench-univer.mjs
 */
import { register } from 'node:module';

register(new URL('./resolve-hook.mjs', import.meta.url));
