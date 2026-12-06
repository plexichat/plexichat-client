/**
 * Pure staged/unstaged model for the PlexiScript VCS workbench.
 *
 * Staging is tracked by file id. When nothing is staged, a commit falls back to
 * all files (matching the existing "commit current state" behaviour).
 */

/** Toggle one file's staged flag, returning a new id array. */
export function toggleStaged(stagedIds, id) {
  var key = String(id == null ? '' : id);
  var list = Array.isArray(stagedIds) ? stagedIds.slice() : [];
  var index = list.indexOf(key);
  if (index === -1) {
    if (key) list.push(key);
  } else {
    list.splice(index, 1);
  }
  return list;
}

/** Add ids to the staged set (unique). */
export function stageFiles(stagedIds, ids) {
  var out = Array.isArray(stagedIds) ? stagedIds.slice() : [];
  (Array.isArray(ids) ? ids : []).forEach(function (id) {
    var key = String(id == null ? '' : id);
    if (key && out.indexOf(key) === -1) out.push(key);
  });
  return out;
}

/** Remove ids from the staged set. */
export function unstageFiles(stagedIds, ids) {
  var remove = (Array.isArray(ids) ? ids : []).map(function (id) { return String(id); });
  return (Array.isArray(stagedIds) ? stagedIds : []).filter(function (id) {
    return remove.indexOf(String(id)) === -1;
  });
}

/** Partition project files into staged and unstaged lists. */
export function partitionFiles(files, stagedIds) {
  var stagedSet = (Array.isArray(stagedIds) ? stagedIds : []).map(String);
  var staged = [];
  var unstaged = [];
  (Array.isArray(files) ? files : []).forEach(function (file) {
    if (stagedSet.indexOf(String(file && file.id)) !== -1) staged.push(file);
    else unstaged.push(file);
  });
  return { staged: staged, unstaged: unstaged };
}

/** Files that will be included in the next commit. */
export function commitTargetFiles(files, stagedIds) {
  var parts = partitionFiles(files, stagedIds);
  return parts.staged.length ? parts.staged : (Array.isArray(files) ? files.slice() : []);
}

/** Counts add/delete/context lines in a line-diff op array. */
export function diffStats(ops) {
  var stats = { adds: 0, dels: 0, context: 0 };
  (Array.isArray(ops) ? ops : []).forEach(function (op) {
    if (!op) return;
    if (op.type === 'add') stats.adds += 1;
    else if (op.type === 'del') stats.dels += 1;
    else stats.context += 1;
  });
  return stats;
}

/** Short "+n / -n" readout for a diff. */
export function diffStatsLabel(stats) {
  var s = stats || diffStats([]);
  return '+' + s.adds + ' / -' + s.dels;
}

/** Section subtitle such as "2 staged · 3 unstaged". */
export function stagingSummary(files, stagedIds) {
  var parts = partitionFiles(files, stagedIds);
  return parts.staged.length + ' staged \u00b7 ' + parts.unstaged.length + ' unstaged';
}

export default {
  toggleStaged,
  stageFiles,
  unstageFiles,
  partitionFiles,
  commitTargetFiles,
  diffStats,
  diffStatsLabel,
  stagingSummary,
};
