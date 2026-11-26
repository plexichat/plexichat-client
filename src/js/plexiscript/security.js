export var BLOCKED_EXTENSIONS = new Set(['.exe','.bat','.cmd','.sh','.ps1','.vbs','.js','.jse','.wsf','.wsh','.psc1','.psc2','.msi','.dll','.so','.dylib']);

export var MAX_FILE_SIZE = 10 * 1024 * 1024;

export var MAX_FILENAME_LENGTH = 255;

export function validateFile(filename) {
  if (!filename || typeof filename !== 'string') {
    return { valid: false, error: 'No filename provided' };
  }
  if (filename.length > MAX_FILENAME_LENGTH) {
    return { valid: false, error: 'Filename exceeds maximum length of ' + MAX_FILENAME_LENGTH + ' characters' };
  }
  var validation = validateExtension(filename);
  return { valid: validation.valid, error: validation.valid ? null : validation.reason };
}

export function validateExtension(filename) {
  if (!filename || typeof filename !== 'string') {
    return { valid: false, reason: 'No filename provided' };
  }
  var dotIdx = filename.lastIndexOf('.');
  if (dotIdx < 0) {
    return { valid: false, reason: 'File has no extension' };
  }
  var ext = filename.substring(dotIdx).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { valid: false, reason: 'File extension ' + ext + ' is blocked for security reasons' };
  }
  return { valid: true, reason: '' };
}

export function detectBinary(content) {
  if (!content) return false;
  if (typeof content !== 'string') return false;
  var nullCount = 0;
  var nonPrintableCount = 0;
  var totalLength = content.length;
  if (totalLength === 0) return false;
  if (totalLength > 8192) totalLength = 8192;
  for (var i = 0; i < totalLength; i++) {
    var code = content.charCodeAt(i);
    if (code === 0) nullCount++;
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) nonPrintableCount++;
  }
  if (nullCount > 0) return true;
  if (nonPrintableCount / totalLength > 0.3) return true;
  return false;
}

export function sanitizePath(filename) {
   if (!filename || typeof filename !== 'string') return '';
   var basename = filename;
   var lastSlash = basename.lastIndexOf('/');
   if (lastSlash >= 0) basename = basename.substring(lastSlash + 1);
   lastSlash = basename.lastIndexOf('\\');
   if (lastSlash >= 0) basename = basename.substring(lastSlash + 1);
   var parts = basename.split('/');
   var resolved = [];
   for (var i = 0; i < parts.length; i++) {
     if (parts[i] === '' || parts[i] === '.') continue;
     if (parts[i] === '..') {
       if (resolved.length > 0) resolved.pop();
       continue;
     }
     resolved.push(parts[i]);
   }
   basename = resolved.join('/');
   basename = basename.replace(/^~+/, '');
   basename = basename.replace(/[<>:"|?*]/g, '_');
   basename = basename.replace(/\0/g, '');
   basename = basename.trim();
   if (basename.length > MAX_FILENAME_LENGTH) {
     basename = basename.substring(0, MAX_FILENAME_LENGTH);
   }
   if (!basename) basename = 'untitled.txt';
   return basename;
 }

export function isPathTraversal(filename) {
   if (!filename || typeof filename !== 'string') return true;
   // Both separators count, exactly as they do for sanitizePath below and for
   // project.js's validateFileName, so a traversal segment behind a backslash
   // is caught instead of being silently rewritten to its basename.
   var parts = filename.split(/[\\/]/);
   for (var i = 0; i < parts.length; i++) {
     if (parts[i] === '..') return true;
   }
   if (filename.indexOf('~') === 0) return true;
   if (filename.indexOf('/') === 0 || filename.indexOf('\\') === 0) return true;
   return false;
 }

export default {
  BLOCKED_EXTENSIONS: BLOCKED_EXTENSIONS,
  MAX_FILE_SIZE: MAX_FILE_SIZE,
  MAX_FILENAME_LENGTH: MAX_FILENAME_LENGTH,
  validateFile: validateFile,
  validateExtension: validateExtension,
  detectBinary: detectBinary,
  sanitizePath: sanitizePath,
  isPathTraversal: isPathTraversal,
};
