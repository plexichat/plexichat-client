import { getSuiteAppManifest } from '../registry/app-manifests.js';

const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const ALLOWED_MODES = new Set(['workspace', 'embedded']);

function safeRouteValue(value) {
    if (value == null || value === '') return null;
    const normalized = String(value);
    return SAFE_ID_PATTERN.test(normalized) ? normalized : null;
}

function safeReturnPath(value) {
    if (!value) return null;
    const normalized = String(value);
    if (!normalized.startsWith('/') || normalized.startsWith('//')) return null;
    try {
        const url = new URL(normalized, window.location.origin);
        return url.origin === window.location.origin
            ? `${url.pathname}${url.search}${url.hash}`
            : null;
    } catch {
        return null;
    }
}

function objectParamForApp(appId) {
    if (appId === 'plexistash') return 'item';
    if (appId === 'plexisum') return 'workbook';
    return 'artifact';
}

function parseSuiteHash(hash = window.location.hash) {
    const params = new URLSearchParams(String(hash).replace(/^#/, ''));
    const context = {
        serverId: safeRouteValue(params.get('server')),
        channelId: safeRouteValue(params.get('channel')),
        conversationId: safeRouteValue(params.get('conversation')),
        returnPath: safeReturnPath(params.get('return')),
    };
    if (params.get('suite') === 'home') {
        return { appId: null, isUniversalHome: true, ...context };
    }

    // ``#suite=<app>`` is a first-class alias for ``#app=<app>`` so suite
    // deep links read consistently with the standalone ``/suite`` shell.
    const rawApp = params.get('app');
    const rawSuiteAlias = params.get('suite');
    const candidateId = rawApp || rawSuiteAlias;
    if (!candidateId) return null;
    const app = getSuiteAppManifest(candidateId);
    if (!app) {
        // An explicitly requested but unknown app must never silently fall
        // back to chat: land on the Suite home instead.
        return { appId: null, isUniversalHome: true, ...context };
    }

    const objectParam = objectParamForApp(app.id);
    const mode = params.get('mode');
    return {
        appId: app.id,
        objectId: safeRouteValue(params.get(objectParam)),
        objectParam,
        serverId: context.serverId,
        channelId: context.channelId,
        conversationId: context.conversationId,
        mode: ALLOWED_MODES.has(mode) ? mode : 'workspace',
        returnPath: context.returnPath,
    };
}

function suiteHomeHash({ context = {}, returnPath = null } = {}) {
    const params = new URLSearchParams({ suite: 'home' });
    const serverId = safeRouteValue(context.serverId);
    const channelId = safeRouteValue(context.channelId);
    const conversationId = safeRouteValue(context.conversationId);
    if (serverId) params.set('server', serverId);
    if (channelId) params.set('channel', channelId);
    if (conversationId) params.set('conversation', conversationId);
    const safePath = safeReturnPath(returnPath);
    if (safePath) params.set('return', safePath);
    return `#${params.toString()}`;
}

function currentChatContext() {
    const currentChannel = window.AppState?.currentChannel;
    const currentServer = window.AppState?.currentServer;
    const serverId = currentServer?.id || currentChannel?.server_id;
    const channelId = currentChannel?.id;
    const channelType = currentChannel?.channel_type;
    const isConversation = channelType === 'dm'
        || channelType === 'group_dm'
        || channelType === 'notes'
        || !serverId
        || String(serverId) === '0';

    return {
        serverId: isConversation ? null : safeRouteValue(serverId),
        channelId: safeRouteValue(channelId),
        conversationId: isConversation ? safeRouteValue(channelId) : null,
    };
}

function suiteHash({ appId, objectId = null, context = {}, mode = 'workspace', returnPath = null } = {}) {
    const app = getSuiteAppManifest(appId);
    if (!app) return '';
    const params = new URLSearchParams({ app: app.id });
    const objectParam = objectParamForApp(app.id);
    const safeObjectId = safeRouteValue(objectId);
    if (safeObjectId) params.set(objectParam, safeObjectId);

    const serverId = safeRouteValue(context.serverId);
    const channelId = safeRouteValue(context.channelId);
    const conversationId = safeRouteValue(context.conversationId);
    if (serverId) params.set('server', serverId);
    if (channelId) params.set('channel', channelId);
    if (conversationId) params.set('conversation', conversationId);
    if (ALLOWED_MODES.has(mode) && mode !== 'workspace') params.set('mode', mode);
    const safePath = safeReturnPath(returnPath);
    if (safePath) params.set('return', safePath);
    return `#${params.toString()}`;
}

function stripSuiteRoute(hash = window.location.hash) {
    const route = parseSuiteHash(hash);
    if (!route) return '';
    const params = new URLSearchParams();
    if (route.serverId) params.set('server', route.serverId);
    if (route.channelId) params.set('channel', route.channelId);
    if (route.conversationId) params.set('conversation', route.conversationId);
    return params.toString() ? `#${params.toString()}` : '';
}

export {
    currentChatContext,
    objectParamForApp,
    parseSuiteHash,
    safeRouteValue,
    stripSuiteRoute,
    suiteHash,
    suiteHomeHash,
};
