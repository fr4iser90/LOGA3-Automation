/**
 * Optional Google Calendar sync via a service account.
 * No GOOGLE_CALENDAR_ID and no key file → nothing is synced.
 * Events are replaced only when the parsed shifts changed.
 * Only events this app created (marker or private loga3 flag) are deleted.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getSettingsDir } = require('./loga3-settings');
const { loadGoogleOAuth, refreshAccessToken } = require('./loga3-google-oauth');

const IMPORT_MARKER = 'Automatisch importiert aus Dienstplan';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

function readGoogleConfig(env = process.env) {
    const calendarId = String(env.GOOGLE_CALENDAR_ID || '').trim();
    const keyRaw = String(env.GOOGLE_SERVICE_ACCOUNT_FILE || '').trim();
    if (!calendarId && !keyRaw) return null;
    if (!calendarId || !keyRaw) {
        throw new Error('Google-Sync braucht GOOGLE_CALENDAR_ID und GOOGLE_SERVICE_ACCOUNT_FILE, oder beides leer.');
    }
    const keyFile = resolveKeyFile(keyRaw);
    if (!fs.existsSync(keyFile)) {
        throw new Error(`Dienstkonto-Datei nicht gefunden: ${keyFile}`);
    }
    return { calendarId, keyFile };
}

function resolveKeyFile(raw) {
    const candidates = [];
    if (path.isAbsolute(raw)) candidates.push(raw);
    else {
        candidates.push(path.resolve(raw));
        candidates.push(path.resolve(__dirname, '..', raw));
    }
    // Docker uses /app/data/...; the same file on the host lives in data/.
    candidates.push(path.resolve(__dirname, '..', 'data', path.basename(raw)));
    if (process.env.LOGA3_PORTABLE_ROOT) {
        candidates.push(path.resolve(process.env.LOGA3_PORTABLE_ROOT, path.basename(raw)));
        if (!path.isAbsolute(raw)) {
            candidates.push(path.resolve(process.env.LOGA3_PORTABLE_ROOT, raw));
        }
    }
    return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function stateFilePath() {
    return path.join(getSettingsDir(), 'calendar-sync-state.json');
}

function canonicalEntries(entries) {
    return entries.map((entry) => ({
        date: entry.date || '',
        type: entry.type || '',
        start: entry.allDay ? '' : (entry.start || ''),
        end: entry.allDay ? '' : (entry.end || ''),
        allDay: Boolean(entry.allDay),
        pause: entry.pause ?? '',
        ist: entry.ist ?? '',
        azkDaily: entry.azkDaily ?? '',
        bereitPercent: entry.bereitPercent ?? '',
        bewertet: entry.bewertet ?? '',
    })).sort((a, b) => (
        a.date.localeCompare(b.date)
        || a.start.localeCompare(b.start)
        || a.type.localeCompare(b.type)
        || a.end.localeCompare(b.end)
    ));
}

function shiftFingerprint(entries) {
    return crypto.createHash('sha256').update(JSON.stringify(canonicalEntries(entries))).digest('hex');
}

function addDays(dateStr, days) {
    const [year, month, day] = String(dateStr).split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(date.getUTCDate()).padStart(2, '0');
    return `${date.getUTCFullYear()}-${mm}-${dd}`;
}

function monthKeyFromDate(dateStr) {
    const match = String(dateStr || '').match(/^(\d{4}-\d{2})/);
    return match ? match[1] : '';
}

function groupByMonth(entries) {
    const groups = new Map();
    for (const entry of entries) {
        const key = monthKeyFromDate(entry.date);
        if (!key) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(entry);
    }
    return [...groups.entries()].sort((left, right) => left[0].localeCompare(right[0]));
}

function monthRange(key) {
    const [year, month] = key.split('-').map(Number);
    const next = new Date(Date.UTC(year, month, 1));
    const nextDay = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
    return {
        timeMin: `${key}-01T00:00:00+01:00`,
        timeMax: `${addDays(nextDay, 2)}T00:00:00+01:00`,
    };
}

function eventMonthKey(event) {
    const start = event && event.start;
    const raw = (start && (start.dateTime || start.date)) || '';
    return monthKeyFromDate(raw);
}

function isOwnedEvent(event) {
    if (event && event.extendedProperties && event.extendedProperties.private
        && event.extendedProperties.private.loga3 === '1') {
        return true;
    }
    return String(event && event.description || '').startsWith(IMPORT_MARKER);
}

function mapHexToGoogleColorId(hex) {
    if (!hex) return null;
    const googleColors = {
        1: '#a4bdfc',
        2: '#7ae7bf',
        3: '#dbadff',
        4: '#ff887c',
        5: '#fbd75b',
        6: '#ffb878',
        7: '#46d6db',
        8: '#e1e1e1',
        9: '#5484ed',
        10: '#51b749',
        11: '#dc2127',
    };
    const target = String(hex).toLowerCase();
    for (const [id, value] of Object.entries(googleColors)) {
        if (value === target) return id;
    }
    if (target.match(/#(22c55e|4ade80|86efac|bbf7d0|51b749|2ecc71|27ae60)/)) return '10';
    if (target.match(/#(eab308|facc15|fef08a|fbd75b|f1c40f|f39c12)/)) return '5';
    if (target.match(/#(3b82f6|60a5fa|93c5fd|5484ed|3498db|2980b9)/)) return '9';
    if (target.match(/#(ef4444|f87171|dc2626|dc2127|e74c3c|c0392b)/)) return '11';
    if (target.match(/#(8b5cf6|a78bfa|dbadff|9b59b6|8e44ad)/)) return '3';
    return null;
}

function buildGoogleEvent(entry, description, colorId) {
    let summary = entry.type || 'Schicht';
    if (!entry.allDay && entry.start && entry.end) {
        summary += ` ${entry.start}–${entry.end}`;
    }
    let endDate = entry.date;
    if (!entry.allDay && entry.start && entry.end && entry.end < entry.start) {
        endDate = addDays(entry.date, 1);
    }
    const event = {
        summary,
        description,
        start: {
            dateTime: entry.allDay
                ? `${entry.date}T00:00:00`
                : `${entry.date}T${entry.start}:00`,
            timeZone: 'Europe/Berlin',
        },
        end: {
            dateTime: entry.allDay
                ? `${entry.date}T23:59:59`
                : `${endDate}T${entry.end}:00`,
            timeZone: 'Europe/Berlin',
        },
        extendedProperties: { private: { loga3: '1' } },
    };
    if (colorId) event.colorId = String(colorId);
    return event;
}

function signServiceAccountJwt(key, nowSeconds = Math.floor(Date.now() / 1000)) {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({
        iss: key.client_email,
        scope: CALENDAR_SCOPE,
        aud: TOKEN_URL,
        iat: nowSeconds,
        exp: nowSeconds + 3600,
    })).toString('base64url');
    const unsigned = `${header}.${payload}`;
    const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(key.private_key);
    return `${unsigned}.${signature.toString('base64url')}`;
}

function readServiceAccount(keyFile) {
    let key;
    try {
        key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    } catch {
        throw new Error('Dienstkonto-Datei ist kein gültiges JSON.');
    }
    if (key.type !== 'service_account' || !key.client_email || !key.private_key) {
        throw new Error('Dienstkonto-Datei braucht type, client_email und private_key.');
    }
    return key;
}

async function errorText(resp) {
    const text = await resp.text();
    try {
        const data = JSON.parse(text);
        const msg = (data.error && data.error.message) || data.error_description || data.error;
        if (msg) return String(msg).slice(0, 240);
    } catch {
        // plain text
    }
    return text.replace(/\s+/g, ' ').slice(0, 240);
}

async function serviceAccountAccessToken(key, fetchImpl) {
    const assertion = signServiceAccountJwt(key);
    const tokenResp = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
        }),
    });
    if (!tokenResp.ok) {
        throw new Error(`Google-Anmeldung fehlgeschlagen (${tokenResp.status}): ${await errorText(tokenResp)}`);
    }
    const tokenJson = await tokenResp.json();
    if (!tokenJson.access_token) throw new Error('Google-Anmeldung lieferte kein access_token.');
    return tokenJson.access_token;
}

/**
 * Calendar API client for both auth modes:
 *  - mode 'service': service-account JWT (Docker/CLI env)
 *  - mode 'oauth':   refresh token from the GUI loopback flow (desktop daily job)
 * The access token is fetched once and reused for the run.
 */
async function createGoogleApi(config, fetchImpl = fetch) {
    let cachedToken = null;
    async function getAccessToken() {
        if (cachedToken) return cachedToken;
        if (config.mode === 'oauth') {
            cachedToken = await refreshAccessToken({
                clientId: config.clientId,
                refreshToken: config.refreshToken,
                fetchImpl,
            });
        } else {
            cachedToken = await serviceAccountAccessToken(readServiceAccount(config.keyFile), fetchImpl);
        }
        return cachedToken;
    }

    const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(config.calendarId)}`;

    async function request(url, options = {}) {
        const token = await getAccessToken();
        const resp = await fetchImpl(url, {
            method: options.method || 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: options.body ? JSON.stringify(options.body) : undefined,
        });
        if (!resp.ok) {
            throw new Error(`Google Kalender ${resp.status}: ${await errorText(resp)}`);
        }
        if (resp.status === 204) return null;
        const text = await resp.text();
        if (!text) return null;
        return JSON.parse(text);
    }

    return {
        async listEvents({ timeMin, timeMax }) {
            const events = [];
            let pageToken = '';
            do {
                const url = new URL(`${base}/events`);
                url.searchParams.set('timeMin', timeMin);
                url.searchParams.set('timeMax', timeMax);
                url.searchParams.set('singleEvents', 'true');
                url.searchParams.set('showDeleted', 'false');
                url.searchParams.set('maxResults', '250');
                if (pageToken) url.searchParams.set('pageToken', pageToken);
                const data = await request(url);
                events.push(...(data.items || []));
                pageToken = data.nextPageToken || '';
            } while (pageToken);
            return events;
        },
        deleteEvent(id) {
            return request(`${base}/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
        },
        insertEvent(event) {
            return request(`${base}/events`, { method: 'POST', body: event });
        },
    };
}

function readState(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return null;
    }
}

function writeState(file, state) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

/** Desktop daily sync: OAuth refresh token saved through the GUI loopback flow. */
function readSavedOAuthConfig() {
    const saved = loadGoogleOAuth();
    if (!saved || !saved.calendarId) return null;
    return {
        mode: 'oauth',
        clientId: saved.clientId,
        refreshToken: saved.refreshToken,
        calendarId: saved.calendarId,
    };
}

/**
 * Auth precedence: explicit service-account env (Docker/CLI) → OAuth refresh
 * token saved via GUI (desktop daily job) → nothing configured.
 */
function resolveSyncConfig(env = process.env) {
    const service = readGoogleConfig(env);
    if (service) return { ...service, mode: 'service' };
    return readSavedOAuthConfig();
}

/**
 * @param {object[]} entries
 * @param {{ env?: NodeJS.ProcessEnv, stateFile?: string, colors?: object, describe?: Function, api?: object, fetchImpl?: Function }} [options]
 */
async function syncShifts(entries, options = {}) {
    const config = resolveSyncConfig(options.env || process.env);
    if (!config) return { skipped: true, reason: 'not-configured' };
    if (!entries || !entries.length) return { skipped: true, reason: 'no-entries' };

    const groups = groupByMonth(entries);
    if (!groups.length) return { skipped: true, reason: 'no-entries' };

    const file = options.stateFile || stateFilePath();
    const previous = readState(file);
    const sameCalendar = previous && previous.calendarId === config.calendarId;
    const stored = sameCalendar && previous.months ? { ...previous.months } : {};
    const pending = groups.filter(([key, monthEntries]) => stored[key]?.fingerprint !== shiftFingerprint(monthEntries));
    const count = groups.reduce((sum, [, monthEntries]) => sum + monthEntries.length, 0);
    if (!pending.length) {
        return { changed: false, count, months: [] };
    }

    const describe = options.describe || ((entry) => `${IMPORT_MARKER}\n${entry.type || ''}`);
    const colors = options.colors || {};
    const api = options.api || await createGoogleApi(config, options.fetchImpl);
    const changedMonths = [];
    let deleted = 0;

    for (const [key, monthEntries] of pending) {
        const range = monthRange(key);
        const existing = await api.listEvents(range);
        const owned = existing.filter((event) => isOwnedEvent(event) && eventMonthKey(event) === key);
        for (const event of owned) {
            await api.deleteEvent(event.id);
            deleted += 1;
        }
        for (const entry of monthEntries) {
            await api.insertEvent(buildGoogleEvent(
                entry,
                describe(entry),
                mapHexToGoogleColorId(colors[entry.type])
            ));
        }
        stored[key] = { fingerprint: shiftFingerprint(monthEntries), count: monthEntries.length };
        changedMonths.push(key);
    }

    writeState(file, {
        calendarId: config.calendarId,
        months: stored,
        updatedAt: new Date().toISOString(),
    });
    return { changed: true, count, deleted, months: changedMonths };
}

module.exports = {
    IMPORT_MARKER,
    readGoogleConfig,
    readSavedOAuthConfig,
    resolveSyncConfig,
    shiftFingerprint,
    addDays,
    groupByMonth,
    monthRange,
    isOwnedEvent,
    mapHexToGoogleColorId,
    buildGoogleEvent,
    signServiceAccountJwt,
    syncShifts,
    stateFilePath,
};
