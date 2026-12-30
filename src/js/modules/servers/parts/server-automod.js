/**
 * AutoMod management UI.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

// Rule names / ids and role names below are server-controlled and interpolated
// into `innerHTML`. Use the canonical static escapers from ui/sanitize.js rather
// than the mutable `window.escapeHtml` / `window.escapeAttribute` bridges: those
// globals are plain writable properties installed by ui/index.js, so a clobbered
// bridge (page script, DOM-clobbering gadget, load-order race) is a stored-XSS
// vector. Static imports are the exact same functions, so behaviour is unchanged.
import {
  escapeHtml,
  escapeAttribute,
} from '../../../ui/sanitize.js';
import {
  validateAutomodTimeout,
  AUTOMOD_TIMEOUT_DEFAULT,
} from './validate-automod-timeout.js';
import {
  validateAutomodPriority,
} from './validate-automod-priority.js';
import {
  clearFieldError,
  flagFieldError,
} from '../../../app/form-field-errors.js';

// ==================== AutoMod Management ====================

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

let currentEditingRuleId = null;

/**
 * Monotonic claim counter for the shared AutoMod tab. The server-settings
 * modal and its #automod-rules-list are reused across server and account
 * switches, so a slow response for a server the user already left could
 * otherwise paint that abandoned server's rules over the newly selected
 * server's tab (or cache them in AppState). Capture the request's server /
 * account context and only paint when this is still the newest request for
 * the server the modal shows.
 */
let automodSettingsLoadGeneration = 0;

async function loadServerAutomod(serverId) {
    const rulesList = document.getElementById('automod-rules-list');
    if (!rulesList) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (automodSettingsLoadGeneration += 1);
    const modalServerId = () =>
        String(document.getElementById('server-settings-modal')?.dataset?.serverId ?? '');
    const isCurrent = () =>
        generation === automodSettingsLoadGeneration
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '')
        // Direct callers outside the modal have no view context to compare.
        && (modalServerId() === '' || contextServerId === modalServerId());

    showElementLoading(rulesList, 'Loading rules...');
    resetAutomodEditor();
    // Drop the previous server's role checkboxes as soon as the load
    // starts; they are rebuilt below only after the roles fetch settles,
    // so an in-flight or rejected fetch never leaves stale options that
    // could be submitted against the new server.
    const roleList = document.getElementById('automod-applied-roles-list');
    if (roleList) roleList.innerHTML = '';

    // Ensure roles are loaded for the selector
    if (!AppState.roles || !AppState.roles[serverId]) {
        const rolesResult = await PlexiAPI.getRoles(serverId);
        if (!isCurrent()) return;
        if (!rolesResult.error) {
            AppState.roles = AppState.roles || {};
            AppState.roles[serverId] = rolesResult;
        }
    }

    if (!isCurrent()) return;
    populateAutomodRoleSelector(serverId);

    const result = await PlexiAPI.getServerAutomodRules(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        rulesList.innerHTML = '<div class="error automod-rules-error" role="alert"><p>Failed to load automod rules</p><button type="button" class="btn btn-secondary automod-rules-retry" aria-label="Retry loading automod rules">Retry</button></div>';
        rulesList.querySelector('.automod-rules-retry')?.addEventListener('click', () => { void loadServerAutomod(serverId); });
        return;
    }

    renderAutomodRules(serverId, Array.isArray(result) ? result : []);
}

function renderAutomodRules(serverId, rules) {
    const rulesList = document.getElementById('automod-rules-list');
    if (!rulesList) return;
    
    if (!rules || rules.length === 0) {
        // `.empty` has no base rule anywhere in the cascade, so this state was
        // unstyled body text with no explanation. Use the shared empty-state
        // pattern (layout, muted ink, centring) as a polite status, and say
        // what the list is for so a fresh server is not a dead end.
        rulesList.innerHTML = '<div class="empty-state" role="status" aria-live="polite"><p>No automod rules defined yet.</p><p>Rules you add will appear here and run on new messages automatically.</p></div>';
        return;
    }
    
    let html = '<table class="settings-table" aria-label="AutoMod rules"><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>';
    
    rules.forEach(rule => {
        html += `
            <tr data-rule-id="${escapeAttribute(rule.id)}">
                <td><strong>${escapeHtml(rule.name)}</strong></td>
                <td><span class="badge">${escapeHtml(rule.rule_type)}</span></td>
                <td><span class="status-dot ${rule.enabled ? 'active' : 'inactive'}"></span> ${rule.enabled ? 'Enabled' : 'Disabled'}</td>
                <td>
                    <div class="table-actions">
                        <button class="btn btn-secondary btn-sm edit-rule-btn">Edit</button>
                        <button class="btn btn-danger btn-sm delete-rule-btn">Delete</button>
                    </div>
                </td>
            </tr>
        `;
    });
    
    html += '</tbody></table>';
    rulesList.innerHTML = html;

    // Add event listeners (avoid onclick for CSP)
    rulesList.querySelectorAll('.edit-rule-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const row = e.target.closest('tr');
            const ruleId = row.dataset.ruleId;
            editAutomodRule(serverId, ruleId);
        });
    });

    rulesList.querySelectorAll('.delete-rule-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const row = e.target.closest('tr');
            const ruleId = row.dataset.ruleId;
            deleteAutomodRule(serverId, ruleId);
        });
    });
}

function populateAutomodRoleSelector(serverId) {
    const list = document.getElementById('automod-applied-roles-list');
    if (!list) return;
    
    const roles = (AppState.roles && AppState.roles[serverId]) || [];
    if (roles.length === 0) {
        list.innerHTML = '<p class="settings-hint">No roles found.</p>';
        return;
    }
    
    list.innerHTML = roles.map(role => {
        const roleColor = typeof role.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(role.color)
            ? role.color
            : 'var(--text-muted)';
        return `
        <label class="checkbox-label">
            <input type="checkbox" class="automod-role-check" value="${escapeAttribute(String(role.id))}">
            <span class="role-pill-mini" style="border-left: 3px solid ${roleColor}">${escapeHtml(role.name)}</span>
        </label>
    `;
    }).join('');
}

function updateAutomodConfigVisibility(ruleType) {
    const sectionMap = {
        keyword: 'automod-config-keyword',
        regex: 'automod-config-regex',
        message_spam: 'automod-config-message-spam',
        mention_spam: 'automod-config-mention-spam',
        invite_links: 'automod-config-invite-links',
        external_links: 'automod-config-external-links',
        caps_percentage: 'automod-config-caps',
        mass_emoji: 'automod-config-emoji',
        repeated_chars: 'automod-config-repeated',
        ai_moderation: 'automod-config-ai'
    };

    Object.values(sectionMap).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    const activeId = sectionMap[ruleType];
    if (activeId) {
        const activeEl = document.getElementById(activeId);
        if (activeEl) activeEl.classList.remove('hidden');
    }

    const regexButton = document.getElementById('open-regex-builder-btn');
    if (regexButton) {
        regexButton.classList.toggle('hidden', ruleType !== 'regex');
    }
}

function resetAutomodEditor() {
    currentEditingRuleId = null;
    // Clear the invalid state (aria-invalid, aria-describedby, correction
    // listener and copy) as well as the visible text so a stale flag cannot
    // survive an editor reset or an account switch.
    clearFieldError('automod-rule-name', 'automod-rule-name-error');
    clearFieldError('automod-rule-priority', 'automod-priority-error');
    clearFieldError('automod-timeout-duration', 'automod-timeout-error');
    const title = document.getElementById('automod-editor-title');
    if (title) title.textContent = 'Create Rule';
    
    const nameInput = document.getElementById('automod-rule-name');
    if (nameInput) nameInput.value = '';
    
    const typeSelect = document.getElementById('automod-rule-type');
    if (typeSelect) typeSelect.value = 'keyword';
    
    const priorityInput = document.getElementById('automod-rule-priority');
    if (priorityInput) priorityInput.value = '0';
    
    const keywordsInput = document.getElementById('automod-keywords');
    if (keywordsInput) keywordsInput.value = '';
    
    const regexInput = document.getElementById('automod-regex');
    if (regexInput) regexInput.value = '';
    
    const severitySelect = document.getElementById('automod-rule-severity');
    if (severitySelect) severitySelect.value = 'medium';
    
    const enabledCheck = document.getElementById('automod-rule-enabled');
    if (enabledCheck) enabledCheck.checked = true;
    
    const checkAllCheck = document.getElementById('automod-rule-check-all');
    if (checkAllCheck) checkAllCheck.checked = false;
    
    const kwCaseCheck = document.getElementById('automod-keyword-case');
    if (kwCaseCheck) kwCaseCheck.checked = false;
    
    const kwWholeCheck = document.getElementById('automod-keyword-whole');
    if (kwWholeCheck) kwWholeCheck.checked = true;
    
    const rxCaseCheck = document.getElementById('automod-regex-case');
    if (rxCaseCheck) rxCaseCheck.checked = false;
    
    const rxMultilineCheck = document.getElementById('automod-regex-multiline');
    if (rxMultilineCheck) rxMultilineCheck.checked = false;

    const spamMaxMessages = document.getElementById('automod-spam-max-messages');
    if (spamMaxMessages) spamMaxMessages.value = '5';
    const spamWindowSeconds = document.getElementById('automod-spam-window-seconds');
    if (spamWindowSeconds) spamWindowSeconds.value = '5';
    const spamDuplicateThreshold = document.getElementById('automod-spam-duplicate-threshold');
    if (spamDuplicateThreshold) spamDuplicateThreshold.value = '3';
    const spamSimilarityThreshold = document.getElementById('automod-spam-similarity-threshold');
    if (spamSimilarityThreshold) spamSimilarityThreshold.value = '0.9';

    const mentionMaxUsers = document.getElementById('automod-mention-max-users');
    if (mentionMaxUsers) mentionMaxUsers.value = '5';
    const mentionMaxRoles = document.getElementById('automod-mention-max-roles');
    if (mentionMaxRoles) mentionMaxRoles.value = '3';
    const mentionMaxTotal = document.getElementById('automod-mention-max-total');
    if (mentionMaxTotal) mentionMaxTotal.value = '10';
    const mentionBlockEveryone = document.getElementById('automod-mention-block-everyone');
    if (mentionBlockEveryone) mentionBlockEveryone.checked = false;
    const mentionUniqueOnly = document.getElementById('automod-mention-unique-only');
    if (mentionUniqueOnly) mentionUniqueOnly.checked = false;

    const inviteBlockAll = document.getElementById('automod-invite-block-all');
    if (inviteBlockAll) inviteBlockAll.checked = true;
    const inviteAllowedCodes = document.getElementById('automod-invite-allowed-codes');
    if (inviteAllowedCodes) inviteAllowedCodes.value = '';
    const inviteCodeLength = document.getElementById('automod-invite-code-length');
    if (inviteCodeLength) inviteCodeLength.value = '8';
    const invitePattern = document.getElementById('automod-invite-pattern');
    if (invitePattern) invitePattern.value = '';

    const externalMode = document.getElementById('automod-external-mode');
    if (externalMode) externalMode.value = 'blacklist';
    const externalBlockAll = document.getElementById('automod-external-block-all');
    if (externalBlockAll) externalBlockAll.checked = false;
    const externalWhitelist = document.getElementById('automod-external-whitelist');
    if (externalWhitelist) externalWhitelist.value = '';
    const externalBlacklist = document.getElementById('automod-external-blacklist');
    if (externalBlacklist) externalBlacklist.value = '';

    const capsMaxPercentage = document.getElementById('automod-caps-max-percentage');
    if (capsMaxPercentage) capsMaxPercentage.value = '70';
    const capsMinLength = document.getElementById('automod-caps-min-length');
    if (capsMinLength) capsMinLength.value = '10';
    const capsIgnoreCommands = document.getElementById('automod-caps-ignore-commands');
    if (capsIgnoreCommands) capsIgnoreCommands.checked = true;

    const emojiMaxCount = document.getElementById('automod-emoji-max-count');
    if (emojiMaxCount) emojiMaxCount.value = '10';
    const emojiMaxPercentage = document.getElementById('automod-emoji-max-percentage');
    if (emojiMaxPercentage) emojiMaxPercentage.value = '50';
    const emojiMinLength = document.getElementById('automod-emoji-min-length');
    if (emojiMinLength) emojiMinLength.value = '5';
    const emojiCountCustom = document.getElementById('automod-emoji-count-custom');
    if (emojiCountCustom) emojiCountCustom.checked = true;
    const emojiCountUnicode = document.getElementById('automod-emoji-count-unicode');
    if (emojiCountUnicode) emojiCountUnicode.checked = true;

    const repeatedMaxRepeats = document.getElementById('automod-repeated-max-repeats');
    if (repeatedMaxRepeats) repeatedMaxRepeats.value = '5';
    const repeatedMinOccurrences = document.getElementById('automod-repeated-min-occurrences');
    if (repeatedMinOccurrences) repeatedMinOccurrences.value = '3';
    const repeatedIgnoreWhitespace = document.getElementById('automod-repeated-ignore-whitespace');
    if (repeatedIgnoreWhitespace) repeatedIgnoreWhitespace.checked = true;
    const repeatedIgnoreNumbers = document.getElementById('automod-repeated-ignore-numbers');
    if (repeatedIgnoreNumbers) repeatedIgnoreNumbers.checked = false;

    const aiBackend = document.getElementById('automod-ai-backend');
    if (aiBackend) aiBackend.value = 'shieldstral';
    const aiScoreThreshold = document.getElementById('automod-ai-score-threshold');
    if (aiScoreThreshold) aiScoreThreshold.value = '';
    const aiCategories = document.getElementById('automod-ai-categories');
    if (aiCategories) aiCategories.value = '';
    
    // Reset timeout config
    const timeoutDuration = document.getElementById('automod-timeout-duration');
    if (timeoutDuration) timeoutDuration.value = '300';
    const timeoutReason = document.getElementById('automod-timeout-reason');
    if (timeoutReason) timeoutReason.value = '';
    const timeoutPanel = document.getElementById('automod-timeout-config');
    if (timeoutPanel) timeoutPanel.classList.add('hidden');

    // Reset applied roles
    document.querySelectorAll('.automod-role-check').forEach(cb => {
        cb.checked = false;
    });
    
    // Reset actions
    document.querySelectorAll('.automod-action-check').forEach(cb => {
        cb.checked = (cb.value === 'delete_message' || cb.value === 'alert_moderators');
    });
    
    updateAutomodConfigVisibility('keyword');
    
    const editorSection = document.getElementById('automod-editor-section');
    if (editorSection) editorSection.classList.add('hidden');
}

async function editAutomodRule(serverId, ruleId) {
    const result = await PlexiAPI.getServerAutomodRules(serverId);
    if (!Array.isArray(result)) return;
    
    const rule = result.find(r => String(r.id) === String(ruleId));
    if (!rule) return;

    // Populate from the editor's defaults. Editing used to paint the rule on
    // top of the previous one's state: hidden type-specific fields survived
    // and resurfaced when the rule type changed, and an inline error flagged
    // by a failed save stayed on a control that now held a valid value
    // (programmatic value assignment fires no input/change event to clear it).
    resetAutomodEditor();
    currentEditingRuleId = ruleId;
    document.getElementById('automod-editor-title').textContent = 'Edit Rule: ' + rule.name;
    document.getElementById('automod-rule-name').value = rule.name;
    document.getElementById('automod-rule-type').value = rule.rule_type;
    document.getElementById('automod-rule-priority').value = rule.priority;
    document.getElementById('automod-rule-enabled').checked = rule.enabled;
    document.getElementById('automod-rule-check-all').checked = rule.check_all;
    
    // Roles
    const appliedRoles = (rule.applied_roles || []).map(String);
    document.querySelectorAll('.automod-role-check').forEach(cb => {
        cb.checked = appliedRoles.includes(String(cb.value));
    });
    
    const severitySelect = document.getElementById('automod-rule-severity');
    if (severitySelect) severitySelect.value = 'medium';

    if (rule.rule_type === 'keyword') {
        document.getElementById('automod-keywords').value = (rule.config.keywords || []).join(', ');
        document.getElementById('automod-keyword-case').checked = !!rule.config.case_sensitive;
        document.getElementById('automod-keyword-whole').checked = !!rule.config.whole_word;
    } else if (rule.rule_type === 'regex') {
        const patterns = (rule.config.patterns || []).map(p => p.pattern).join('\n');
        document.getElementById('automod-regex').value = patterns;
        const first = rule.config.patterns?.[0] || {};
        document.getElementById('automod-regex-case').checked = !!first.case_sensitive;
        document.getElementById('automod-regex-multiline').checked = !!first.multiline;
        if (severitySelect && first.severity) severitySelect.value = first.severity;
    } else if (rule.rule_type === 'message_spam') {
        document.getElementById('automod-spam-max-messages').value = rule.config.max_messages ?? 5;
        document.getElementById('automod-spam-window-seconds').value = rule.config.window_seconds ?? 5;
        document.getElementById('automod-spam-duplicate-threshold').value = rule.config.duplicate_threshold ?? 3;
        document.getElementById('automod-spam-similarity-threshold').value = rule.config.similarity_threshold ?? 0.9;
    } else if (rule.rule_type === 'mention_spam') {
        document.getElementById('automod-mention-max-users').value = rule.config.max_user_mentions ?? 5;
        document.getElementById('automod-mention-max-roles').value = rule.config.max_role_mentions ?? 3;
        document.getElementById('automod-mention-max-total').value = rule.config.max_total_mentions ?? 10;
        document.getElementById('automod-mention-block-everyone').checked = !!rule.config.block_everyone;
        document.getElementById('automod-mention-unique-only').checked = !!rule.config.count_unique_only;
    } else if (rule.rule_type === 'invite_links') {
        document.getElementById('automod-invite-block-all').checked = rule.config.block_all ?? true;
        document.getElementById('automod-invite-allowed-codes').value = (rule.config.allowed_codes || []).join(', ');
        document.getElementById('automod-invite-code-length').value = rule.config.code_length ?? 8;
        document.getElementById('automod-invite-pattern').value = rule.config.pattern ?? '';
    } else if (rule.rule_type === 'external_links') {
        document.getElementById('automod-external-mode').value = rule.config.mode ?? 'blacklist';
        document.getElementById('automod-external-block-all').checked = !!rule.config.block_all;
        document.getElementById('automod-external-whitelist').value = (rule.config.whitelist || []).join(', ');
        document.getElementById('automod-external-blacklist').value = (rule.config.blacklist || []).join(', ');
    } else if (rule.rule_type === 'caps_percentage') {
        document.getElementById('automod-caps-max-percentage').value = rule.config.max_percentage ?? 70;
        document.getElementById('automod-caps-min-length').value = rule.config.min_length ?? 10;
        document.getElementById('automod-caps-ignore-commands').checked = rule.config.ignore_commands ?? true;
    } else if (rule.rule_type === 'mass_emoji') {
        document.getElementById('automod-emoji-max-count').value = rule.config.max_emoji ?? 10;
        document.getElementById('automod-emoji-max-percentage').value = rule.config.max_percentage ?? 50;
        document.getElementById('automod-emoji-min-length').value = rule.config.min_length ?? 5;
        document.getElementById('automod-emoji-count-custom').checked = rule.config.count_custom ?? true;
        document.getElementById('automod-emoji-count-unicode').checked = rule.config.count_unicode ?? true;
    } else if (rule.rule_type === 'repeated_chars') {
        document.getElementById('automod-repeated-max-repeats').value = rule.config.max_repeats ?? 5;
        document.getElementById('automod-repeated-min-occurrences').value = rule.config.min_occurrences ?? 3;
        document.getElementById('automod-repeated-ignore-whitespace').checked = rule.config.ignore_whitespace ?? true;
        document.getElementById('automod-repeated-ignore-numbers').checked = !!rule.config.ignore_numbers;
    } else if (rule.rule_type === 'ai_moderation') {
        document.getElementById('automod-ai-backend').value = rule.config.backend ?? 'shieldstral';
        document.getElementById('automod-ai-score-threshold').value = rule.config.score_threshold ?? '';
        document.getElementById('automod-ai-categories').value = (rule.config.categories || []).join(', ');
        if (severitySelect && rule.config.severity) severitySelect.value = rule.config.severity;
    }

    updateAutomodConfigVisibility(rule.rule_type);
    
    // Actions
    const actionTypes = rule.actions.map(a => a.action_type);
    document.querySelectorAll('.automod-action-check').forEach(cb => {
        cb.checked = actionTypes.includes(cb.value);
    });

    const timeoutAction = rule.actions.find(a => a.action_type === 'timeout_user');
    const timeoutConfig = document.getElementById('automod-timeout-config');
    if (timeoutAction) {
        if (timeoutConfig) timeoutConfig.classList.remove('hidden');
        const durationInput = document.getElementById('automod-timeout-duration');
        if (durationInput) durationInput.value = timeoutAction.duration_seconds || 300;
        const reasonInput = document.getElementById('automod-timeout-reason');
        if (reasonInput) reasonInput.value = timeoutAction.reason || '';
    } else {
        if (timeoutConfig) timeoutConfig.classList.add('hidden');
    }
    
    document.getElementById('automod-editor-section').classList.remove('hidden');
    // A CSS @media rule cannot override a JS scroll behavior option. Fall
    // back to an instant jump for reduced-motion users; everyone else keeps
    // the smooth scroll.
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    document.getElementById('automod-editor-section').scrollIntoView({ behavior });
}

async function saveAutomodRule(serverId) {
    const saveBtn = document.getElementById('save-automod-rule-btn');
    // Mirror the Overview / Channels / Role guards: a double click (or a
    // programmatic dispatch while disabled) must not start a second write
    // that could create a duplicate rule, or settle last over newer values.
    if (saveBtn?.disabled) return;
    // Keep the inline errors local to this save cycle so a stale message or
    // invalid flag cannot survive an editor reset or an account switch (cloud
    // settings are reloaded per account and the editor is rebuilt per modal
    // open). Clear the full linked state, not just the visible copy.
    clearFieldError('automod-rule-name', 'automod-rule-name-error');
    clearFieldError('automod-rule-priority', 'automod-priority-error');
    clearFieldError('automod-timeout-duration', 'automod-timeout-error');

    const name = document.getElementById('automod-rule-name').value.trim();
    const ruleType = document.getElementById('automod-rule-type').value;
    
    if (!name) {
        // A toast alone left the offending control unflagged, unlinked and
        // unfocused. Flag it through the shared helper (aria-invalid,
        // aria-describedby, announcement, focus and clear-on-correction) and
        // keep the toast copy unchanged for parity.
        const message = 'Rule name is required';
        flagFieldError('automod-rule-name', 'automod-rule-name-error', message);
        window.showToast(message, 'error');
        return;
    }
    
    const config = {};
    const getOptionalInt = (value, label, min) => {
        if (value === '' || value === null || value === undefined) return null;
        const parsed = parseInt(value, 10);
        if (!Number.isFinite(parsed)) {
            window.showToast(`${label} must be a number`, 'error');
            return undefined;
        }
        if (min !== null && parsed < min) {
            window.showToast(`${label} must be at least ${min}`, 'error');
            return undefined;
        }
        return parsed;
    };
    const getOptionalFloat = (value, label, min, max) => {
        if (value === '' || value === null || value === undefined) return null;
        const parsed = parseFloat(value);
        if (!Number.isFinite(parsed)) {
            window.showToast(`${label} must be a number`, 'error');
            return undefined;
        }
        if (min !== null && parsed < min) {
            window.showToast(`${label} must be at least ${min}`, 'error');
            return undefined;
        }
        if (max !== null && parsed > max) {
            window.showToast(`${label} must be at most ${max}`, 'error');
            return undefined;
        }
        return parsed;
    };

    if (ruleType === 'keyword') {
        config.keywords = document.getElementById('automod-keywords').value.split(',').map(s => s.trim()).filter(Boolean);
        config.case_sensitive = document.getElementById('automod-keyword-case').checked;
        config.whole_word = document.getElementById('automod-keyword-whole').checked;
        if (config.keywords.length === 0) {
            window.showToast('At least one keyword is required', 'error');
            return;
        }
    } else if (ruleType === 'regex') {
        const patterns = document.getElementById('automod-regex').value.split('\n').map(s => s.trim()).filter(Boolean);
        if (patterns.length === 0) {
            window.showToast('At least one regex pattern is required', 'error');
            return;
        }
        config.patterns = patterns.map(p => ({
            pattern: p,
            case_sensitive: document.getElementById('automod-regex-case').checked,
            multiline: document.getElementById('automod-regex-multiline').checked,
            severity: document.getElementById('automod-rule-severity').value
        }));
    } else if (ruleType === 'message_spam') {
        const maxMessages = getOptionalInt(document.getElementById('automod-spam-max-messages').value, 'Max Messages', 1);
        if (maxMessages === undefined) return;
        const windowSeconds = getOptionalInt(document.getElementById('automod-spam-window-seconds').value, 'Window Seconds', 1);
        if (windowSeconds === undefined) return;
        const duplicateThreshold = getOptionalInt(document.getElementById('automod-spam-duplicate-threshold').value, 'Duplicate Threshold', 1);
        if (duplicateThreshold === undefined) return;
        const similarityThreshold = getOptionalFloat(document.getElementById('automod-spam-similarity-threshold').value, 'Similarity Threshold', 0, 1);
        if (similarityThreshold === undefined) return;
        if (maxMessages !== null) config.max_messages = maxMessages;
        if (windowSeconds !== null) config.window_seconds = windowSeconds;
        if (duplicateThreshold !== null) config.duplicate_threshold = duplicateThreshold;
        if (similarityThreshold !== null) config.similarity_threshold = similarityThreshold;
    } else if (ruleType === 'mention_spam') {
        const maxUsers = getOptionalInt(document.getElementById('automod-mention-max-users').value, 'Max User Mentions', 0);
        if (maxUsers === undefined) return;
        const maxRoles = getOptionalInt(document.getElementById('automod-mention-max-roles').value, 'Max Role Mentions', 0);
        if (maxRoles === undefined) return;
        const maxTotal = getOptionalInt(document.getElementById('automod-mention-max-total').value, 'Max Total Mentions', 0);
        if (maxTotal === undefined) return;
        if (maxUsers !== null) config.max_user_mentions = maxUsers;
        if (maxRoles !== null) config.max_role_mentions = maxRoles;
        if (maxTotal !== null) config.max_total_mentions = maxTotal;
        config.block_everyone = document.getElementById('automod-mention-block-everyone').checked;
        config.count_unique_only = document.getElementById('automod-mention-unique-only').checked;
    } else if (ruleType === 'invite_links') {
        config.block_all = document.getElementById('automod-invite-block-all').checked;
        const allowedCodes = document.getElementById('automod-invite-allowed-codes').value.split(',').map(s => s.trim()).filter(Boolean);
        if (allowedCodes.length > 0) config.allowed_codes = allowedCodes;
        const codeLength = getOptionalInt(document.getElementById('automod-invite-code-length').value, 'Code Length', 1);
        if (codeLength === undefined) return;
        if (codeLength !== null) config.code_length = codeLength;
        const pattern = document.getElementById('automod-invite-pattern').value.trim();
        if (pattern) config.pattern = pattern;
    } else if (ruleType === 'external_links') {
        config.mode = document.getElementById('automod-external-mode').value;
        if (!['whitelist', 'blacklist'].includes(config.mode)) {
            window.showToast('Mode must be whitelist or blacklist', 'error');
            return;
        }
        config.block_all = document.getElementById('automod-external-block-all').checked;
        const whitelist = document.getElementById('automod-external-whitelist').value.split(',').map(s => s.trim()).filter(Boolean);
        const blacklist = document.getElementById('automod-external-blacklist').value.split(',').map(s => s.trim()).filter(Boolean);
        if (whitelist.length > 0) config.whitelist = whitelist;
        if (blacklist.length > 0) config.blacklist = blacklist;
    } else if (ruleType === 'caps_percentage') {
        const maxPercentage = getOptionalFloat(document.getElementById('automod-caps-max-percentage').value, 'Max Percentage', 0, 100);
        if (maxPercentage === undefined) return;
        const minLength = getOptionalInt(document.getElementById('automod-caps-min-length').value, 'Min Length', 1);
        if (minLength === undefined) return;
        if (maxPercentage !== null) config.max_percentage = maxPercentage;
        if (minLength !== null) config.min_length = minLength;
        config.ignore_commands = document.getElementById('automod-caps-ignore-commands').checked;
    } else if (ruleType === 'mass_emoji') {
        const maxEmoji = getOptionalInt(document.getElementById('automod-emoji-max-count').value, 'Max Emoji', 1);
        if (maxEmoji === undefined) return;
        const maxPercentage = getOptionalFloat(document.getElementById('automod-emoji-max-percentage').value, 'Max Percentage', 0, 100);
        if (maxPercentage === undefined) return;
        const minLength = getOptionalInt(document.getElementById('automod-emoji-min-length').value, 'Min Length', 1);
        if (minLength === undefined) return;
        if (maxEmoji !== null) config.max_emoji = maxEmoji;
        if (maxPercentage !== null) config.max_percentage = maxPercentage;
        if (minLength !== null) config.min_length = minLength;
        config.count_custom = document.getElementById('automod-emoji-count-custom').checked;
        config.count_unicode = document.getElementById('automod-emoji-count-unicode').checked;
    } else if (ruleType === 'repeated_chars') {
        const maxRepeats = getOptionalInt(document.getElementById('automod-repeated-max-repeats').value, 'Max Repeats', 2);
        if (maxRepeats === undefined) return;
        const minOccurrences = getOptionalInt(document.getElementById('automod-repeated-min-occurrences').value, 'Min Occurrences', 1);
        if (minOccurrences === undefined) return;
        if (maxRepeats !== null) config.max_repeats = maxRepeats;
        if (minOccurrences !== null) config.min_occurrences = minOccurrences;
        config.ignore_whitespace = document.getElementById('automod-repeated-ignore-whitespace').checked;
        config.ignore_numbers = document.getElementById('automod-repeated-ignore-numbers').checked;
    } else if (ruleType === 'ai_moderation') {
        config.backend = document.getElementById('automod-ai-backend').value;
        if (!['shieldstral', 'openai', 'perspective', 'custom'].includes(config.backend)) {
            window.showToast('AI backend must be shieldstral, openai, perspective, or custom', 'error');
            return;
        }
        const scoreThreshold = getOptionalFloat(document.getElementById('automod-ai-score-threshold').value, 'Score Threshold', 0, 1);
        if (scoreThreshold === undefined) return;
        if (scoreThreshold !== null) config.score_threshold = scoreThreshold;
        const categories = document.getElementById('automod-ai-categories').value.split(',').map(s => s.trim()).filter(Boolean);
        if (categories.length > 0) config.categories = categories;
        config.severity = document.getElementById('automod-rule-severity').value;
    }
    
    // The "Timeout User" action advertises a minimum of 60 seconds, but the
    // old `parseInt(value) || 300` path sent sub-60 / negative / fractional /
    // non-numeric values (or silently coerced them to 300) with no feedback.
    // Validate once up front so a bad value stops the save with an inline error.
    let timeoutDuration = AUTOMOD_TIMEOUT_DEFAULT;
    if (document.querySelector('.automod-action-check[value="timeout_user"]')?.checked) {
        const timeoutValidation = validateAutomodTimeout(
            document.getElementById('automod-timeout-duration')?.value,
        );
        if (!timeoutValidation.ok) {
            // Link the inline reason to the duration field, flag it, announce
            // it and focus it so keyboard users land on what must be fixed.
            flagFieldError(
                'automod-timeout-duration',
                'automod-timeout-error',
                timeoutValidation.error,
            );
            return;
        }
        timeoutDuration = timeoutValidation.value;
    }

    const actions = Array.from(document.querySelectorAll('.automod-action-check:checked')).map(cb => {
        const action = {
            action_type: cb.value,
            notify_user: true
        };
        
        if (cb.value === 'timeout_user') {
            const reason = document.getElementById('automod-timeout-reason')?.value || '';
            action.duration_seconds = timeoutDuration;
            action.reason = reason;
        }
        
        return action;
    });

    const appliedRoles = Array.from(document.querySelectorAll('.automod-role-check:checked')).map(cb => cb.value);

    // Priority used `parseInt(value) || 0`: fractional values were truncated,
    // negatives / out-of-range values were sent unchanged and non-numeric input
    // was silently coerced to 0 with no inline feedback. Validate it the same
    // way as the other numeric fields so a bad value stops the save.
    const priorityValidation = validateAutomodPriority(
        document.getElementById('automod-rule-priority')?.value,
    );
    if (!priorityValidation.ok) {
        flagFieldError(
            'automod-rule-priority',
            'automod-priority-error',
            priorityValidation.error,
        );
        return;
    }

    const data = {
        name,
        rule_type: ruleType,
        config,
        actions,
        applied_roles: appliedRoles,
        priority: priorityValidation.value,
        enabled: document.getElementById('automod-rule-enabled').checked,
        check_all: document.getElementById('automod-rule-check-all').checked
    };
    
    // Disable synchronously before the first await so a re-entrant call
    // sees the guard; release in finally on success, refusal and failure.
    if (saveBtn?.disabled) return;
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.setAttribute('aria-busy', 'true');
    }
    try {
        let result;
        if (currentEditingRuleId) {
            result = await PlexiAPI.updateAutomodRule(serverId, currentEditingRuleId, data);
        } else {
            result = await PlexiAPI.createAutomodRule(serverId, data);
        }

        if (result.error) {
            window.showToast('Failed to save rule: ' + result.error.message, 'error');
        } else {
            window.showToast('Automod rule saved!', 'success');
            loadServerAutomod(serverId);
        }
    } catch (err) {
        const reason = typeof err?.message === 'string' ? err.message.trim() : '';
        window.showToast('Failed to save rule: ' + (reason || 'request failed'), 'error');
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.removeAttribute('aria-busy');
        }
    }
}

async function deleteAutomodRule(serverId, ruleId) {
    if (!confirm('Are you sure you want to delete this automod rule?')) return;
    
    const result = await PlexiAPI.deleteAutomodRule(serverId, ruleId);
    if (result.error) {
        window.showToast('Failed to delete rule: ' + result.error.message, 'error');
    } else {
        window.showToast('Rule deleted', 'success');
        loadServerAutomod(serverId);
    }
}

export {
  currentEditingRuleId,
  loadServerAutomod,
  renderAutomodRules,
  populateAutomodRoleSelector,
  updateAutomodConfigVisibility,
  resetAutomodEditor,
  editAutomodRule,
  saveAutomodRule,
  deleteAutomodRule,
};
