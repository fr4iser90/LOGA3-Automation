/**
 * Calendar sync decisions without calling Google or reading real credentials.
 *   node test/test-calendar-sync.js
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseCliOptions } = require('../src/loga3-cli-args');
const { parseDailyAt, msUntilNext } = require('../src/loga3-daily-schedule');
const { getDailyMonths } = require('../src/loga3-inventory');
const { extractTextFromPdfBuffer } = require('../src/loga3-pdf-text');
const { loadConverterFns } = require('../src/loga3-shifts');
const {
    readGoogleConfig,
    readSavedOAuthConfig,
    resolveSyncConfig,
    shiftFingerprint,
    buildGoogleEvent,
    isOwnedEvent,
    mapHexToGoogleColorId,
    signServiceAccountJwt,
    syncShifts,
    IMPORT_MARKER,
} = require('../src/loga3-calendar-sync');
const { saveGoogleOAuth, loadGoogleOAuth, oauthFilePath } = require('../src/loga3-google-oauth');

const TINY_PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 18 Tf 72 720 Td (Hello) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`);

function sampleEntry(type = 'F') {
    return {
        type,
        date: '2026-12-01',
        start: '07:35',
        end: '15:50',
        allDay: false,
    };
}

function testDockerPathFallback() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loga3-key-'));
    const keyFile = path.join(dir, 'sync-test-key.json');
    fs.writeFileSync(keyFile, '{}');
    const previous = process.env.LOGA3_PORTABLE_ROOT;
    process.env.LOGA3_PORTABLE_ROOT = dir;
    try {
        const config = readGoogleConfig({
            GOOGLE_CALENDAR_ID: 'test.calendar.google.com',
            GOOGLE_SERVICE_ACCOUNT_FILE: '/app/data/sync-test-key.json',
        });
        assert.strictEqual(config.keyFile, keyFile);
    } finally {
        if (previous === undefined) delete process.env.LOGA3_PORTABLE_ROOT;
        else process.env.LOGA3_PORTABLE_ROOT = previous;
    }
    console.log('PASS docker key path falls back to the local data file');
}

async function testConfigSkipped() {
    assert.strictEqual(readGoogleConfig({}), null);
    assert.throws(
        () => readGoogleConfig({ GOOGLE_CALENDAR_ID: 'abc.calendar.google.com' }),
        /GOOGLE_CALENDAR_ID/
    );
    const previous = process.env.LOGA3_PORTABLE_ROOT;
    process.env.LOGA3_PORTABLE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'loga3-empty-'));
    try {
        const skipped = await syncShifts([sampleEntry()], {
            env: {},
            stateFile: path.join(os.tmpdir(), 'loga3-sync-unused.json'),
        });
        assert.deepStrictEqual(skipped, { skipped: true, reason: 'not-configured' });
    } finally {
        if (previous === undefined) delete process.env.LOGA3_PORTABLE_ROOT;
        else process.env.LOGA3_PORTABLE_ROOT = previous;
    }
    console.log('PASS sync stays off without Google settings');
}

function mockResponse(status, body) {
    const text = typeof body === 'string' ? body : JSON.stringify(body ?? {});
    return {
        ok: status >= 200 && status < 300,
        status,
        async text() { return text; },
        async json() { return JSON.parse(text); },
    };
}

async function testOAuthSyncPath() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loga3-oauth-'));
    const previous = process.env.LOGA3_PORTABLE_ROOT;
    process.env.LOGA3_PORTABLE_ROOT = dir;
    try {
        saveGoogleOAuth({
            clientId: 'test-client.apps.googleusercontent.com',
            refreshToken: 'test-refresh',
            calendarId: 'dienstplan@group.calendar.google.com',
        });
        const saved = loadGoogleOAuth();
        assert.strictEqual(saved.refreshToken, 'test-refresh');
        assert.strictEqual(saved.calendarId, 'dienstplan@group.calendar.google.com');

        const calls = [];
        const fetchImpl = async (rawUrl, init = {}) => {
            const url = String(rawUrl);
            const method = init.method || 'GET';
            calls.push(`${method} ${url}`);
            if (url === 'https://oauth2.googleapis.com/token') {
                assert.ok(String(init.body).includes('grant_type=refresh_token'));
                assert.ok(String(init.body).includes('client_id=test-client'));
                return mockResponse(200, { access_token: 'tok-1', expires_in: 3600 });
            }
            if (method === 'GET' && url.includes('/events?')) {
                return mockResponse(200, {
                    items: [
                        {
                            id: 'owned-1',
                            extendedProperties: { private: { loga3: '1' } },
                            start: { dateTime: '2026-12-01T07:35:00' },
                        },
                        { id: 'foreign-1', description: 'Geburtstag', start: { dateTime: '2026-12-02T00:00:00' } },
                    ],
                });
            }
            if (method === 'DELETE') return mockResponse(204, null);
            if (method === 'POST' && url.includes('/events')) {
                const event = JSON.parse(init.body);
                calls.push(`insert:${event.summary}`);
                assert.strictEqual(event.extendedProperties.private.loga3, '1');
                return mockResponse(200, { id: 'new-1' });
            }
            throw new Error(`unexpected call: ${method} ${url}`);
        };

        const result = await syncShifts([sampleEntry()], {
            env: {},
            stateFile: path.join(dir, 'state.json'),
            fetchImpl,
        });
        assert.strictEqual(result.changed, true);
        assert.strictEqual(result.deleted, 1);
        assert.ok(calls.some((line) => line.startsWith('insert:F 07:35')));
        const encodedCalendar = encodeURIComponent('dienstplan@group.calendar.google.com');
        assert.ok(calls.includes(
            `DELETE https://www.googleapis.com/calendar/v3/calendars/${encodedCalendar}/events/owned-1`
        ));
        // foreign events are never deleted on the server path either
        assert.ok(!calls.some((line) => line.includes('foreign-1')));
    } finally {
        if (previous === undefined) delete process.env.LOGA3_PORTABLE_ROOT;
        else process.env.LOGA3_PORTABLE_ROOT = previous;
    }
    console.log('PASS daily sync via saved OAuth refresh token');
}

async function testOAuthExpiredAndPrecedence() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loga3-oauth2-'));
    const previous = process.env.LOGA3_PORTABLE_ROOT;
    process.env.LOGA3_PORTABLE_ROOT = dir;
    try {
        saveGoogleOAuth({ clientId: 'c', refreshToken: 'r', calendarId: 'cal' });

        // 1) invalid_grant → friendly, actionable message
        await assert.rejects(
            () => syncShifts([sampleEntry()], {
                env: {},
                stateFile: path.join(dir, 'state.json'),
                fetchImpl: async () => mockResponse(400, { error: 'invalid_grant', error_description: 'Bad Request' }),
            }),
            /neu verbinden|reconnect/i
        );

        // 2) no calendar chosen → treated as not configured
        saveGoogleOAuth({ clientId: 'c', refreshToken: 'r', calendarId: '' });
        const skipped = await syncShifts([sampleEntry()], { env: {}, stateFile: path.join(dir, 's2.json') });
        assert.deepStrictEqual(skipped, { skipped: true, reason: 'not-configured' });

        // 3) service-account env wins over a saved OAuth token
        const keyFile = path.join(dir, 'key.json');
        fs.writeFileSync(keyFile, '{}');
        const config = resolveSyncConfig({
            GOOGLE_CALENDAR_ID: 'test.calendar.google.com',
            GOOGLE_SERVICE_ACCOUNT_FILE: keyFile,
        });
        assert.strictEqual(config.mode, 'service');
        assert.strictEqual(readSavedOAuthConfig(), null);
    } finally {
        if (previous === undefined) delete process.env.LOGA3_PORTABLE_ROOT;
        else process.env.LOGA3_PORTABLE_ROOT = previous;
    }
    console.log('PASS OAuth expiry message, calendar requirement, and env precedence');
}

async function testChangeDetection() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loga3-sync-'));
    const keyFile = path.join(dir, 'key.json');
    fs.writeFileSync(keyFile, JSON.stringify({
        type: 'service_account',
        client_email: 'sync-test@example.iam.gserviceaccount.com',
        private_key: 'not-used',
    }));
    const stateFile = path.join(dir, 'state.json');
    const env = {
        GOOGLE_CALENDAR_ID: 'test.calendar.google.com',
        GOOGLE_SERVICE_ACCOUNT_FILE: keyFile,
    };
    const calls = [];
    const api = {
        async listEvents(range) {
            const month = range.timeMin.slice(0, 7);
            calls.push(`list:${month}`);
            return [
                {
                    id: `owned-${month}`,
                    description: IMPORT_MARKER,
                    start: { dateTime: `${month}-02T07:35:00` },
                    extendedProperties: { private: { loga3: '1' } },
                },
                {
                    id: `spill-${month}`,
                    description: IMPORT_MARKER,
                    start: { dateTime: '2026-11-30T19:50:00' },
                    extendedProperties: { private: { loga3: '1' } },
                },
                { id: 'foreign', description: 'Birthday', start: { dateTime: `${month}-03T00:00:00` } },
            ];
        },
        async deleteEvent(id) { calls.push(`del:${id}`); },
        async insertEvent(event) { calls.push(`ins:${event.summary}`); },
    };
    const december = sampleEntry();
    const january = { ...sampleEntry('S'), date: '2027-01-04' };
    const first = await syncShifts([december, january], { env, stateFile, api, colors: { F: '#22c55e' } });
    assert.strictEqual(first.changed, true);
    assert.strictEqual(first.deleted, 2);
    assert.deepStrictEqual(first.months, ['2026-12', '2027-01']);
    assert.deepStrictEqual(calls, [
        'list:2026-12', 'del:owned-2026-12', 'ins:F 07:35–15:50',
        'list:2027-01', 'del:owned-2027-01', 'ins:S 07:35–15:50',
    ]);
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.strictEqual(saved.calendarId, 'test.calendar.google.com');
    assert.ok(saved.months['2026-12'].fingerprint);
    assert.ok(saved.months['2027-01'].fingerprint);

    calls.length = 0;
    const second = await syncShifts([december, january], { env, stateFile, api });
    assert.strictEqual(second.changed, false);
    assert.deepStrictEqual(calls, []);

    calls.length = 0;
    const swapped = { ...january, type: 'F' };
    const third = await syncShifts([december, swapped], { env, stateFile, api });
    assert.deepStrictEqual(third.months, ['2027-01']);
    assert.deepStrictEqual(calls, [
        'list:2027-01', 'del:owned-2027-01', 'ins:F 07:35–15:50',
    ]);
    console.log('PASS calendar write only for the changed month');
}

function testEventShape() {
    const night = buildGoogleEvent({
        type: 'B38',
        date: '2026-12-01',
        start: '19:50',
        end: '07:35',
    }, 'desc', '11');
    assert.strictEqual(night.end.dateTime, '2026-12-02T07:35:00');
    assert.strictEqual(night.extendedProperties.private.loga3, '1');
    assert.strictEqual(night.colorId, '11');
    assert.strictEqual(isOwnedEvent({ description: `${IMPORT_MARKER} – keine Gewähr.` }), true);
    assert.strictEqual(isOwnedEvent({ description: 'other' }), false);
    assert.strictEqual(mapHexToGoogleColorId('#22c55e'), '10');
    assert.notStrictEqual(shiftFingerprint([sampleEntry()]), shiftFingerprint([sampleEntry('S')]));
    console.log('PASS event shape and ownership');
}

function testJwtAndSchedule() {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const jwt = signServiceAccountJwt({
        client_email: 'sync-test@example.iam.gserviceaccount.com',
        private_key: pem,
    }, 1_700_000_000);
    assert.strictEqual(jwt.split('.').length, 3);
    assert.deepStrictEqual(parseDailyAt('06:00'), { hour: 6, minute: 0 });
    assert.strictEqual(parseDailyAt('24:00'), null);
    const now = new Date(2026, 10, 30, 5, 0, 0);
    assert.strictEqual(msUntilNext(6, 0, now), 60 * 60 * 1000);
    const syncCmd = parseCliOptions(['sync']);
    const dailyCmd = parseCliOptions(['daily', '--next', '3'], {});
    assert.strictEqual(syncCmd.command, 'sync');
    assert.strictEqual(dailyCmd.command, 'daily');
    assert.strictEqual(dailyCmd.targets.length, 3);
    assert.deepStrictEqual(getDailyMonths(3, new Date(2026, 11, 4)), [
        { month: 12, year: 2026 },
        { month: 1, year: 2027 },
        { month: 2, year: 2027 },
        { month: 3, year: 2027 },
    ]);
    console.log('PASS jwt, schedule, and CLI commands');
}

async function testParserImport() {
    const text = await extractTextFromPdfBuffer(TINY_PDF);
    assert.ok(text.includes('Hello'));
    const { parseTimeSheet } = await loadConverterFns();
    const parser = () => ({
        year: '2026',
        month: '12',
        mainEntries: [{ date: '2026-12-01', start: '07:35', end: '15:50' }],
        bereitschaftEntries: [],
    });
    const mapping = {
        presets: {
            Anästhesie: {
                '07:35-15:50': { code: 'F', isValidated: true },
            },
        },
    };
    const parsed = parseTimeSheet('ignored', 'pflege', 'op-bereich', 'Anästhesie', mapping, parser);
    assert.strictEqual(parsed.entries[0].type, 'F');
    assert.strictEqual(parsed.entries[0].date, '2026-12-01');
    console.log('PASS PDF text and converter import');
}

async function main() {
    testDockerPathFallback();
    await testConfigSkipped();
    await testChangeDetection();
    await testOAuthSyncPath();
    await testOAuthExpiredAndPrecedence();
    testEventShape();
    testJwtAndSchedule();
    await testParserImport();
    console.log('PASS calendar sync');
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
