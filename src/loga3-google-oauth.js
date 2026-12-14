/**
 * Google OAuth for the headless daily sync (P1-4).
 *
 * The GUI connects once through a "Desktop app" OAuth client (installed-app
 * loopback flow, no client secret needed): the user signs in at Google in the
 * system browser, Google redirects to this machine's GUI server, and we store
 * the long-lived refresh token locally (data/google-oauth.json, mode 0600).
 * The daily job then exchanges the refresh token for access tokens without
 * any browser — no service account required for end users.
 *
 * Service accounts (Docker/CLI env) still take precedence in calendar-sync.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getSettingsDir } = require('./loga3-settings');
const { t } = require('./loga3-i18n');

const OAUTH_FILE = 'google-oauth.json';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

const STATE_TTL_MS = 10 * 60 * 1000;
const pendingStates = new Map();

function oauthFilePath() {
    return path.join(getSettingsDir(), OAUTH_FILE);
}

function loadGoogleOAuth() {
    try {
        const data = JSON.parse(fs.readFileSync(oauthFilePath(), 'utf8'));
        if (!data.clientId || !data.refreshToken) return null;
        return {
            clientId: String(data.clientId),
            refreshToken: String(data.refreshToken),
            calendarId: String(data.calendarId || ''),
            updatedAt: data.updatedAt || null,
        };
    } catch {
        return null;
    }
}

function saveGoogleOAuth(data) {
    const file = oauthFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({
        clientId: data.clientId,
        refreshToken: data.refreshToken,
        calendarId: data.calendarId || '',
        updatedAt: new Date().toISOString(),
    }, null, 2)}\n`, { mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch { /* Windows may ignore mode */ }
}

function deleteGoogleOAuth() {
    try { fs.unlinkSync(oauthFilePath()); } catch { /* already gone */ }
}

/** One-shot CSRF state for the loopback flow (10 minute TTL). */
function createConnectState() {
    const state = crypto.randomBytes(24).toString('base64url');
    pendingStates.set(state, Date.now());
    for (const [key, created] of pendingStates) {
        if (Date.now() - created > STATE_TTL_MS) pendingStates.delete(key);
    }
    return state;
}

function consumeConnectState(state) {
    const created = pendingStates.get(String(state || ''));
    pendingStates.delete(String(state || ''));
    return Boolean(created && Date.now() - created <= STATE_TTL_MS);
}

function buildAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: CALENDAR_SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        state,
    });
    return `${AUTH_URL}?${params.toString()}`;
}

async function parseTokenResponse(resp) {
    const text = await resp.text();
    let data = {};
    try { data = JSON.parse(text); } catch { /* plain text */ }
    if (!resp.ok) {
        const detail = data.error_description || data.error || text.slice(0, 200);
        const error = new Error(`Google-Token-Endpunkt (${resp.status}): ${detail}`);
        if (data.error === 'invalid_grant') {
            // User-facing: reconnect via GUI. Raw detail stays for logs.
            error.invalidGrant = true;
            error.detail = String(detail);
            error.message = t('googleTokenExpired');
        }
        throw error;
    }
    return data;
}

/** authorization_code → { access_token, refresh_token }. Installed app: no client secret. */
async function exchangeCode({ clientId, code, redirectUri, fetchImpl = fetch }) {
    const resp = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: clientId,
            code,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
        }),
    });
    const data = await parseTokenResponse(resp);
    if (!data.access_token || !data.refresh_token) {
        throw new Error(t('googleTokenMissing'));
    }
    return data;
}

/** Refresh token → fresh access token (headless daily job). */
async function refreshAccessToken({ clientId, refreshToken, fetchImpl = fetch }) {
    const resp = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: clientId,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
        }),
    });
    const data = await parseTokenResponse(resp);
    if (!data.access_token) {
        throw new Error(t('googleTokenMissing'));
    }
    // Google rotates refresh tokens for some client types — keep the newest.
    if (data.refresh_token) {
        const saved = loadGoogleOAuth();
        if (saved && saved.refreshToken === refreshToken) {
            saveGoogleOAuth({ ...saved, refreshToken: data.refresh_token });
        }
    }
    return data.access_token;
}

/** Best effort: revoke at Google, then the local copy is removed by the caller. */
async function revokeRefreshToken(refreshToken, fetchImpl = fetch) {
    try {
        await fetchImpl(`${REVOKE_URL}?token=${encodeURIComponent(refreshToken)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
    } catch {
        // offline or already revoked — local deletion still happens
    }
}

module.exports = {
    OAUTH_FILE,
    CALENDAR_SCOPE,
    oauthFilePath,
    loadGoogleOAuth,
    saveGoogleOAuth,
    deleteGoogleOAuth,
    createConnectState,
    consumeConnectState,
    buildAuthUrl,
    exchangeCode,
    refreshAccessToken,
    revokeRefreshToken,
};