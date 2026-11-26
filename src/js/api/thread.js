/**
 * @fileoverview Thread API - full channel thread lifecycle.
 * @module api/thread
 */

import { request } from './core.js';

async function listChannelThreads(channelId) {
  return request("GET", `/channels/${channelId}/threads`);
}
async function listArchivedThreads(channelId) {
  return request("GET", `/channels/${channelId}/threads/archived`);
}
async function listMyThreads() {
  return request("GET", `/users/@me/threads`);
}
async function createThread(channelId, { name, thread_type="public", auto_archive_duration=1440, parent_message_id=null }) {
  const body = { name, thread_type, auto_archive_duration };
  if (parent_message_id) body.parent_message_id = String(parent_message_id);
  return request("POST", `/channels/${channelId}/threads`, body);
}
async function getThread(threadId) {
  return request("GET", `/threads/${threadId}`);
}
async function updateThread(threadId, { name, auto_archive_duration }) {
  const body = {};
  if (name) body.name = name;
  if (auto_archive_duration) body.auto_archive_duration = auto_archive_duration;
  return request("PATCH", `/threads/${threadId}`, body);
}
async function deleteThread(threadId) {
  return request("DELETE", `/threads/${threadId}`);
}
async function joinThread(threadId) { return request("POST", `/threads/${threadId}/join`); }
async function leaveThread(threadId) { return request("POST", `/threads/${threadId}/leave`); }
async function getThreadMembers(threadId) { return request("GET", `/threads/${threadId}/members`); }
async function addThreadMember(threadId, userId) { return request("POST", `/threads/${threadId}/members/${userId}`); }
async function removeThreadMember(threadId, userId) { return request("DELETE", `/threads/${threadId}/members/${userId}`); }
async function archiveThread(threadId) { return request("POST", `/threads/${threadId}/archive`); }
async function unarchiveThread(threadId) { return request("POST", `/threads/${threadId}/unarchive`); }
async function lockThread(threadId) { return request("POST", `/threads/${threadId}/lock`); }
async function unlockThread(threadId) { return request("POST", `/threads/${threadId}/unlock`); }
async function getThreadMessages(threadId, { limit=50, before_id=null, after_id=null }={}) {
  let url = `/threads/${threadId}/messages?limit=${limit}`;
  if (before_id) url += `&before_id=${encodeURIComponent(String(before_id))}`;
  if (after_id) url += `&after_id=${encodeURIComponent(String(after_id))}`;
  return request("GET", url);
}
async function sendThreadMessage(threadId, content) {
  return request("POST", `/threads/${threadId}/messages`, { content });
}
// legacy slowmode kept for compat
async function setThreadSlowmode(threadId, intervalMs) {
  return request("PUT", `/features/threads/${threadId}/slowmode`, { interval_ms: intervalMs });
}
async function getThreadSlowmode(threadId) {
  return request("GET", `/features/threads/${threadId}/slowmode`);
}

export {
  listChannelThreads,
  listArchivedThreads,
  listMyThreads,
  createThread,
  getThread,
  updateThread,
  deleteThread,
  joinThread,
  leaveThread,
  getThreadMembers,
  addThreadMember,
  removeThreadMember,
  archiveThread,
  unarchiveThread,
  lockThread,
  unlockThread,
  getThreadMessages,
  sendThreadMessage,
  setThreadSlowmode,
  getThreadSlowmode,
};
