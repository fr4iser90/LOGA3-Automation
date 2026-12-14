/**
 * Run the daily fetch + optional calendar sync inside the long-lived GUI process.
 * Set LOGA3_DAILY_AT=HH:MM (container local time). Unset → no schedule.
 */
const path = require('path');
const { spawn } = require('child_process');
const { t } = require('./loga3-i18n');

function parseDailyAt(value) {
    const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return null;
    return { hour, minute };
}

function msUntilNext(hour, minute, now = new Date()) {
    const next = new Date(now);
    next.setSeconds(0, 0);
    next.setHours(hour, minute, 0, 0);
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
    return next.getTime() - now.getTime();
}

function startDailySchedule(hooks = {}) {
    const raw = String(process.env.LOGA3_DAILY_AT || '').trim();
    if (!raw) return { stop() {} };
    const at = parseDailyAt(raw);
    if (!at) {
        console.error(t('dailyBadTime', { value: raw }));
        return { stop() {} };
    }

    const isBusy = hooks.isBusy || (() => false);
    const setBusy = hooks.setBusy || (() => {});
    const onLog = typeof hooks.onLog === 'function' ? hooks.onLog : null;
    const say = (message) => {
        if (onLog) onLog(message);
        else console.log(message);
    };
    let timer = null;
    let child = null;
    let stopped = false;

    function arm(delay) {
        if (stopped) return;
        timer = setTimeout(run, delay);
        if (typeof timer.unref === 'function') timer.unref();
    }

    function run() {
        if (stopped) return;
        if (isBusy()) {
            console.log(t('dailyBusy'));
            arm(15 * 60 * 1000);
            return;
        }
        const script = path.join(__dirname, 'loga3-daily-run.js');
        setBusy(true);
        child = spawn(process.execPath, [script, 'daily'], {
            env: process.env,
            stdio: onLog ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        });
        if (onLog) {
            const forward = (chunk) => chunk.toString().split('\n').forEach((line) => {
                if (line.trim()) onLog(line);
            });
            child.stdout.on('data', forward);
            child.stderr.on('data', forward);
        }
        child.on('close', () => {
            child = null;
            setBusy(false);
            arm(msUntilNext(at.hour, at.minute));
        });
    }

    const first = msUntilNext(at.hour, at.minute);
    const when = `${String(at.hour).padStart(2, '0')}:${String(at.minute).padStart(2, '0')}`;
    say(t('dailyScheduled', { time: when }));
    arm(first);

    return {
        stop() {
            stopped = true;
            if (timer) clearTimeout(timer);
            if (child) child.kill('SIGTERM');
        },
    };
}

module.exports = {
    parseDailyAt,
    msUntilNext,
    startDailySchedule,
};
