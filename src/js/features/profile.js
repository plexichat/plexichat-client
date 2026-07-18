import { showToast } from './utils.js';

export async function showEditProfileModal() {
    let modal = document.getElementById('edit-profile-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'edit-profile-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large">
                <div class="modal-header">
                    <h2><i class="ph ph-user"></i> Edit Profile</h2>
                    <button class="icon-btn" data-close>&times;</button>
                </div>
                <form id="edit-profile-form">
                    <div class="form-group">
                        <label for="profile-bio">Bio</label>
                        <textarea id="profile-bio" class="form-input" rows="3" maxlength="1000" placeholder="Tell the world about yourself..."></textarea>
                    </div>
                    <div class="form-row">
                        <div class="form-group col">
                            <label for="profile-status">Custom Status</label>
                            <input type="text" id="profile-status" class="form-input" maxlength="128" placeholder="What are you up to?">
                        </div>
                        <div class="form-group col">
                            <label for="profile-status-emoji">Status Emoji</label>
                            <input type="text" id="profile-status-emoji" class="form-input" maxlength="32" placeholder="💻">
                        </div>
                    </div>
                    <div class="form-row">
                        <div class="form-group col">
                            <label for="profile-pronouns">Pronouns</label>
                            <input type="text" id="profile-pronouns" class="form-input" maxlength="40" placeholder="they/them">
                        </div>
                        <div class="form-group col">
                            <label for="profile-location">Location</label>
                            <input type="text" id="profile-location" class="form-input" maxlength="100" placeholder="San Francisco, CA">
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="profile-timezone">Timezone</label>
                        <input type="text" id="profile-timezone" class="form-input" maxlength="64" placeholder="America/Los_Angeles">
                    </div>
                    <div class="settings-card">
                        <h3>Social Links</h3>
                        <div class="form-group">
                            <label for="profile-github">GitHub</label>
                            <input type="url" id="profile-github" class="form-input" placeholder="https://github.com/username">
                        </div>
                        <div class="form-group">
                            <label for="profile-twitter">Twitter</label>
                            <input type="url" id="profile-twitter" class="form-input" placeholder="https://twitter.com/username">
                        </div>
                        <div class="form-group">
                            <label for="profile-website">Website</label>
                            <input type="url" id="profile-website" class="form-input" placeholder="https://yoursite.com">
                        </div>
                    </div>
                    <div id="edit-profile-error" class="error-message"></div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                        <button type="submit" class="btn btn-primary">Save Profile</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));

        modal.querySelector('#edit-profile-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const errorEl = modal.querySelector('#edit-profile-error');
            errorEl.textContent = '';

            const socialLinks = [];
            const github = modal.querySelector('#profile-github').value.trim();
            const twitter = modal.querySelector('#profile-twitter').value.trim();
            const website = modal.querySelector('#profile-website').value.trim();
            if (github) socialLinks.push({ platform: 'github', url: github });
            if (twitter) socialLinks.push({ platform: 'twitter', url: twitter });
            if (website) socialLinks.push({ platform: 'website', url: website });

            const data = {
                bio: modal.querySelector('#profile-bio').value.trim() || null,
                status: modal.querySelector('#profile-status').value.trim() || null,
                status_emoji: modal.querySelector('#profile-status-emoji').value.trim() || null,
                pronouns: modal.querySelector('#profile-pronouns').value.trim() || null,
                location: modal.querySelector('#profile-location').value.trim() || null,
                timezone: modal.querySelector('#profile-timezone').value.trim() || null,
                social_links: socialLinks.length > 0 ? socialLinks : null,
            };

            const result = await PlexiAPI.updateMyProfile(data);
            if (result.error) {
                errorEl.textContent = result.error.message;
            } else {
                showToast('Profile updated!', 'success');
                modal.classList.add('hidden');
            }
        });
    }

    try {
        const profile = await PlexiAPI.getUserProfile(AppState.currentUser?.id);
        if (!profile.error && profile) {
            modal.querySelector('#profile-bio').value = profile.bio || '';
            modal.querySelector('#profile-status').value = profile.status || '';
            modal.querySelector('#profile-status-emoji').value = profile.status_emoji || '';
            modal.querySelector('#profile-pronouns').value = profile.pronouns || '';
            modal.querySelector('#profile-location').value = profile.location || '';
            modal.querySelector('#profile-timezone').value = profile.timezone || '';
            if (profile.social_links) {
                profile.social_links.forEach(link => {
                    const field = modal.querySelector(`#profile-${link.platform}`);
                    if (field) field.value = link.url;
                });
            }
        }
    } catch {}

    modal.classList.remove('hidden');
}