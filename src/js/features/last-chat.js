export async function saveCurrentLastChat() {
    if (!AppState.currentChannel) return;

    const channelId = AppState.currentChannel.id;
    const lastMsgId = AppState.messages[channelId]?.slice(-1)?.[0]?.id;

    try {
        await PlexiAPI.saveLastChat(channelId, lastMsgId || null, null);
    } catch {
        // Silent - best effort
    }
}