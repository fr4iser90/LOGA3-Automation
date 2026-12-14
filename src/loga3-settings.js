const fs = require('fs');
const path = require('path');
const { normalizeLocale, getLocale, setLocale, t } = require('./loga3-i18n');

const PROJECT_ROOT = path.join(__dirname, '..');
const SETTINGS_FILE = 'loga3-settings.json';

const DEFAULT_CONVERT = {
    hospital: 'st-elisabeth-leipzig',
    group: 'pflege',
    area: 'op-bereich',
    preset: 'Anästhesie',
    showMonthSummary: true,
    richEventDetails: false,
    // Public OAuth web client (ShiftPlanConverter) — not a secret
    googleClientId: '443643010945-l4r4n5t6vaj93tcqs8jlbvccltd06kaf.apps.googleusercontent.com',
};

function getSettingsDir() {
    if (process.env.LOGA3_PORTABLE_ROOT) {
        return path.resolve(process.env.LOGA3_PORTABLE_ROOT);
    }
    return path.join(PROJECT_ROOT, 'data');
}

function getSettingsPath() {
    return path.join(getSettingsDir(), SETTINGS_FILE);
}

function normalizeConvert(raw = {}) {
    return {
        hospital: String(raw.hospital || DEFAULT_CONVERT.hospital).trim() || DEFAULT_CONVERT.hospital,
        group: String(raw.group || DEFAULT_CONVERT.group).trim() || DEFAULT_CONVERT.group,
        area: String(raw.area || DEFAULT_CONVERT.area).trim() || DEFAULT_CONVERT.area,
        preset: String(raw.preset || '').trim(),
        showMonthSummary: raw.showMonthSummary === undefined
            ? DEFAULT_CONVERT.showMonthSummary
            : Boolean(raw.showMonthSummary),
        richEventDetails: raw.richEventDetails === undefined
            ? DEFAULT_CONVERT.richEventDetails
            : Boolean(raw.richEventDetails),
        googleClientId: String(raw.googleClientId || DEFAULT_CONVERT.googleClientId).trim()
            || DEFAULT_CONVERT.googleClientId,
    };
}

function normalizeBaseUrl(raw) {
    const url = String(raw || '').trim();
    if (!url) return '';
    return url;
}

/** Lenient read for existing files: invalid/absent → '' (null stays null = never set). */
function readDailyAt(raw) {
    if (raw === undefined || raw === null) return null;
    const value = String(raw).trim();
    if (!value) return '';
    const match = value.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return '';
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return '';
    return value;
}

/** Strict validation for GUI saves: '' disables, anything else must be HH:MM. */
function requireDailyAt(raw) {
    const value = String(raw === undefined || raw === null ? '' : raw).trim();
    if (!value) return '';
    const lenient = readDailyAt(value);
    if (lenient === null || lenient === '') {
        throw new Error(t('errDailyAt'));
    }
    return value;
}

/**
 * LOGA3 tenant URL — never hardcode employer hosts in source.
 * Priority: LOGA3_BASE_URL env → GUI settings → loga3-config.js (caller).
 */
function resolveBaseUrl(configBaseUrl = '') {
    const fromEnv = normalizeBaseUrl(process.env.LOGA3_BASE_URL);
    if (fromEnv) return fromEnv;
    const fromSettings = normalizeBaseUrl(loadSettings().baseUrl);
    if (fromSettings) return fromSettings;
    const fromConfig = normalizeBaseUrl(configBaseUrl);
    if (fromConfig) return fromConfig;
    return '';
}

function loadSettings() {
    const filePath = getSettingsPath();
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const data = JSON.parse(raw);
        return {
            username: String(data.username || ''),
            password: String(data.password || ''),
            baseUrl: normalizeBaseUrl(data.baseUrl),
            headless: data.headless === undefined ? null : Boolean(data.headless),
            dailyAt: readDailyAt(data.dailyAt),
            googleDesktopClientId: String(data.googleDesktopClientId || '').trim(),
            locale: normalizeLocale(data.locale) || null,
            convert: normalizeConvert(data.convert || {}),
        };
    } catch {
        return {
            username: '',
            password: '',
            baseUrl: '',
            headless: null,
            dailyAt: null,
            googleDesktopClientId: '',
            locale: null,
            convert: normalizeConvert({}),
        };
    }
}

/**
 * "Desktop app" OAuth client ID for the daily-sync loopback flow (public,
 * not a secret). Env wins so Docker/CLI can override; once the Owner creates
 * the client it can also be baked in as a default here.
 */
function resolveGoogleDesktopClientId(settings = loadSettings()) {
    return String(process.env.LOGA3_GOOGLE_CLIENT_ID_DESKTOP || settings.googleDesktopClientId || '').trim();
}

function isConfigured(settings = loadSettings()) {
    const hasCreds = Boolean(
        (process.env.LOGA3_USERNAME && process.env.LOGA3_PASSWORD)
        || (settings.username && settings.password)
    );
    const hasUrl = Boolean(resolveBaseUrl(settings.baseUrl));
    return hasCreds && hasUrl;
}

/**
 * Persist settings. Empty password keeps the previous one (change-username-only).
 */
function saveSettings(patch = {}) {
    const current = loadSettings();
    const next = {
        username: patch.username !== undefined ? String(patch.username).trim() : current.username,
        password: current.password,
        baseUrl: patch.baseUrl !== undefined
            ? normalizeBaseUrl(patch.baseUrl)
            : current.baseUrl,
        headless: patch.headless !== undefined ? Boolean(patch.headless) : current.headless,
        dailyAt: patch.dailyAt !== undefined ? requireDailyAt(patch.dailyAt) : current.dailyAt,
        googleDesktopClientId: patch.googleDesktopClientId !== undefined
            ? String(patch.googleDesktopClientId).trim()
            : current.googleDesktopClientId,
        locale: patch.locale !== undefined
            ? (normalizeLocale(patch.locale) || current.locale || 'de')
            : current.locale,
        convert: patch.convert !== undefined
            ? normalizeConvert({ ...current.convert, ...patch.convert })
            : current.convert,
    };

    if (patch.password !== undefined && String(patch.password).length > 0) {
        next.password = String(patch.password);
    }

    if (!next.username) {
        if (process.env.LOGA3_USERNAME) {
            next.username = process.env.LOGA3_USERNAME;
        } else {
            throw new Error(t('errUsername'));
        }
    }
    if (!next.password) {
        const envOk = Boolean(process.env.LOGA3_USERNAME && process.env.LOGA3_PASSWORD);
        if (!envOk) {
            throw new Error(t('errPassword'));
        }
    }
    if (!next.baseUrl && !normalizeBaseUrl(process.env.LOGA3_BASE_URL)) {
        throw new Error(t('errBaseUrl'));
    }
    if (!next.baseUrl) {
        next.baseUrl = normalizeBaseUrl(process.env.LOGA3_BASE_URL);
    }

    const dir = getSettingsDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const filePath = getSettingsPath();
    const toWrite = {
        username: next.username,
        password: next.password,
        baseUrl: next.baseUrl,
        headless: next.headless,
        googleDesktopClientId: next.googleDesktopClientId,
        locale: next.locale,
        convert: next.convert,
    };
    // null = never set by the GUI → keep the key out so Docker/CLI env wins.
    if (next.dailyAt !== null && next.dailyAt !== undefined) {
        toWrite.dailyAt = next.dailyAt;
    }
    fs.writeFileSync(filePath, `${JSON.stringify(toWrite, null, 2)}\n`, { mode: 0o600 });
    try {
        fs.chmodSync(filePath, 0o600);
    } catch {
        // Windows may ignore mode
    }

    if (next.locale) setLocale(next.locale);
    if (next.headless !== null) {
        process.env.LOGA3_HEADLESS = next.headless ? '1' : '0';
    }

    if (next.baseUrl) {
        process.env.LOGA3_BASE_URL = next.baseUrl;
    }
    if (typeof next.dailyAt === 'string') {
        process.env.LOGA3_DAILY_AT = next.dailyAt;
    }

    return {
        configured: true,
        username: next.username,
        baseUrl: next.baseUrl || resolveBaseUrl(),
        headless: next.headless === null ? undefined : next.headless,
        dailyAt: next.dailyAt === null || next.dailyAt === undefined ? '' : next.dailyAt,
        locale: next.locale || getLocale(),
        convert: next.convert,
        path: filePath,
    };
}

function getPublicSettings() {
    const settings = loadSettings();
    const envConfigured = Boolean(process.env.LOGA3_USERNAME && process.env.LOGA3_PASSWORD);
    const locale = getLocale();
    let headless;
    if (settings.headless !== null) {
        headless = settings.headless;
    } else if (process.env.LOGA3_HEADLESS !== undefined) {
        headless = process.env.LOGA3_HEADLESS === '1' || process.env.LOGA3_HEADLESS === 'true';
    } else {
        headless = undefined;
    }
    return {
        configured: isConfigured(settings),
        username: process.env.LOGA3_USERNAME || settings.username || '',
        baseUrl: resolveBaseUrl(settings.baseUrl),
        headless,
        dailyAt: typeof settings.dailyAt === 'string' ? settings.dailyAt : '',
        googleDesktopClientId: resolveGoogleDesktopClientId(settings),
        locale,
        convert: settings.convert,
        source: envConfigured ? 'env' : (settings.username ? 'gui' : 'none'),
        settingsPath: getSettingsPath(),
    };
}

/** Fill process env from saved GUI settings when env/config not set. */
function applySettingsToEnv(env = process.env) {
    const settings = loadSettings();
    if (!env.LOGA3_USERNAME && settings.username) {
        env.LOGA3_USERNAME = settings.username;
    }
    if (!env.LOGA3_PASSWORD && settings.password) {
        env.LOGA3_PASSWORD = settings.password;
    }
    if (!env.LOGA3_BASE_URL && settings.baseUrl) {
        env.LOGA3_BASE_URL = settings.baseUrl;
    }
    // GUI checkbox is source of truth once set (overrides stale process env).
    if (settings.headless !== null) {
        env.LOGA3_HEADLESS = settings.headless ? '1' : '0';
    }
    // dailyAt: a saved string (incl. '' = disabled) wins over env; null = never
    // set in the GUI, so Docker/CLI LOGA3_DAILY_AT keeps working.
    if (typeof settings.dailyAt === 'string') {
        env.LOGA3_DAILY_AT = settings.dailyAt;
    }
    const desktopClientId = resolveGoogleDesktopClientId(settings);
    if (desktopClientId) {
        env.LOGA3_GOOGLE_CLIENT_ID_DESKTOP = desktopClientId;
    }
    if (!env.LOGA3_LOCALE && settings.locale) {
        env.LOGA3_LOCALE = settings.locale;
    } else if (!env.LOGA3_LOCALE) {
        env.LOGA3_LOCALE = 'de';
    }
    return env;
}

module.exports = {
    DEFAULT_CONVERT,
    getSettingsDir,
    getSettingsPath,
    loadSettings,
    saveSettings,
    isConfigured,
    getPublicSettings,
    applySettingsToEnv,
    normalizeConvert,
    normalizeBaseUrl,
    resolveBaseUrl,
    resolveGoogleDesktopClientId,
};
