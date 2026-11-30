/**
 * Headless daily job: fetch the next months, then sync Google Calendar
 * when credentials are set and the shifts changed.
 *
 *   node src/loga3-daily-run.js daily
 *   node src/loga3-daily-run.js sync
 */
const path = require('path');

require('dotenv').config({
    path: process.env.LOGA3_PORTABLE_ROOT
        ? path.join(process.env.LOGA3_PORTABLE_ROOT, '.env')
        : path.join(__dirname, '..', '.env'),
    quiet: true,
});

const Loga3Complete = require('./loga3-complete');
const { getNextNMonths } = require('./loga3-inventory');
const { applySettingsToEnv } = require('./loga3-settings');
const { t } = require('./loga3-i18n');
const { loadShiftEntries } = require('./loga3-shifts');
const { syncShifts } = require('./loga3-calendar-sync');

applySettingsToEnv(process.env);

function monthList(targets) {
    return targets
        .map((target) => `${target.year}-${String(target.month).padStart(2, '0')}`)
        .join(', ');
}

async function fetchMonths(targets) {
    const complete = new Loga3Complete({ exitAfter: true, targets });
    return complete.run();
}

async function runSync(options = {}) {
    let loaded;
    try {
        loaded = await loadShiftEntries({ targets: options.targets });
    } catch (error) {
        console.error(t('syncFailed', { message: error.message || error }));
        return 1;
    }

    console.log(t('syncParsed', { count: loaded.entries.length, files: loaded.files.length }));

    try {
        const result = await syncShifts(loaded.entries, {
            colors: loaded.colors,
            describe: loaded.describe,
        });
        if (result.skipped && result.reason === 'not-configured') {
            console.log(t('syncSkipped'));
            return 0;
        }
        if (result.skipped && result.reason === 'no-entries') {
            console.log(t('syncNoEntries'));
            return 0;
        }
        if (!result.changed) {
            console.log(t('syncUnchanged', { count: result.count }));
            return 0;
        }
        console.log(t('syncUpdated', {
            count: result.count,
            deleted: result.deleted,
            months: (result.months || []).join(', '),
        }));
        return 0;
    } catch (error) {
        console.error(t('syncFailed', { message: error.message || error }));
        return 1;
    }
}

async function runDaily(options = {}) {
    const targets = options.targets && options.targets.length
        ? options.targets
        : getNextNMonths(Number(process.env.LOGA3_DAILY_NEXT) || 3);
    console.log(t('dailyStart', { months: monthList(targets) }));
    await fetchMonths(targets);
    return runSync({ targets });
}

if (require.main === module) {
    const command = process.argv[2] === 'sync' ? 'sync' : 'daily';
    const run = command === 'sync' ? runSync() : runDaily();
    run.then((code) => {
        process.exit(code || 0);
    }).catch((error) => {
        console.error(t('syncFailed', { message: error.message || error }));
        process.exit(1);
    });
}

module.exports = {
    runSync,
    runDaily,
};
