import { sanitizePath as sanitizePathSegment } from "./security.js";

export function openFileFromDisk() {
  var input = document.createElement('input');
  input.type = 'file';
  input.style.display = 'none';
  document.body.appendChild(input);

  return new Promise(function (resolve, reject) {
    input.onchange = function () {
      var files = input.files;
      if (!files || files.length === 0) {
        resolve(null);
        input.remove();
        return;
      }
      var file = files[0];
      var reader = new FileReader();
      reader.onload = function () {
        resolve({
          name: file.name,
          path: file.name,
          content: reader.result,
          size: file.size,
          type: file.type,
        });
        input.remove();
      };
      reader.onerror = function () {
        reject(new Error('Failed to read file: ' + file.name));
        input.remove();
      };
      reader.readAsText(file);
    };
    input.oncancel = function () {
      resolve(null);
      input.remove();
    };
    input.click();
  });
}

export function saveToDisk(filename, content) {
  if (!filename) filename = 'untitled.txt';
  if (!content && content !== '') content = '';
  var blob = new Blob([content], { type: 'text/plain' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = sanitizePath(filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export function readFileContent(file) {
  return new Promise(function (resolve, reject) {
    if (!file) reject(new Error('No file provided'));
    var reader = new FileReader();
    reader.onload = function () { resolve(reader.result); };
    reader.onerror = function () { reject(new Error('Failed to read file')); };
    reader.readAsText(file);
  });
}

export function saveFileToFile(filename, content, mimeType) {
  if (!filename) filename = 'untitled.txt';
  if (!content && content !== '') content = '';
  mimeType = mimeType || 'text/plain';
  var blob = new Blob([content], { type: mimeType });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = sanitizePath(filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export function importFile(fileObj) {
  if (!fileObj) return Promise.reject(new Error('No file provided'));
  return new Promise(function (resolve, reject) {
    if (fileObj.content !== undefined) {
      resolve({
        name: fileObj.name || fileObj.filename || 'imported',
        path: fileObj.path || fileObj.name || 'imported',
        content: fileObj.content,
        language: '',
        size: typeof fileObj.content === 'string' ? fileObj.content.length : 0,
      });
      return;
    }
    if (fileObj instanceof File || fileObj instanceof Blob) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve({
          name: fileObj.name || 'imported',
          path: fileObj.name || 'imported',
          content: reader.result,
          language: '',
          size: reader.result.length,
        });
      };
      reader.onerror = function () {
        reject(new Error('Failed to import file'));
      };
      reader.readAsText(fileObj);
    } else {
      reject(new Error('Invalid file object'));
    }
  });
}

export function exportFileContent(filename, content, mimeType) {
  if (!content && content !== '') return false;
  return saveFileToFile(filename, content, mimeType);
}

export function readFileAsText(file) {
  return new Promise(function (resolve, reject) {
    if (!file) reject(new Error('No file provided'));
    var reader = new FileReader();
    reader.onload = function () { resolve(reader.result); };
    reader.onerror = function () { reject(new Error('Failed to read file')); };
    reader.readAsText(file);
  });
}

export function downloadBlob(content, filename, mimeType) {
  if (!content) return false;
  if (!filename) filename = 'download.txt';
  mimeType = mimeType || 'text/plain';
  var blob = new Blob([content], { type: mimeType });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  // A download filename is attacker-influenced (e.g. a shared workbook title).
  // Route it through the same sanitizer as every other save path so directory
  // components, "..", reserved characters, NUL bytes and over-long names
  // cannot leak into the suggested file name.
  a.download = sanitizePath(filename);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

function sanitizePath(filename) {
  // Delegate to the shared sanitizer so this module cannot drift into a
  // weaker clone again. It strips directory/traversal segments, reserved
  // characters, NUL bytes and caps the length; it returns '' for empty
  // input, so fall back to a usable default here.
  return sanitizePathSegment(filename) || 'untitled.txt';
}

export default {
  openFileFromDisk: openFileFromDisk,
  saveFileToFile: saveFileToFile,
  saveToDisk: saveToDisk,
  importFile: importFile,
  exportFileContent: exportFileContent,
  readFileAsText: readFileAsText,
  readFileContent: readFileContent,
  downloadBlob: downloadBlob,
};
