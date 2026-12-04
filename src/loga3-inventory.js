const fs = require('fs');
const path = require('path');
const { monthLabels } = require('./loga3-i18n');

/** Repo root (parent of src/) */
const PROJECT_ROOT = path.join(__dirname, '..');

const MONTH_NAMES = [
    'januar', 'februar', 'märz', 'april', 'mai', 'juni',
    'juli', 'august', 'september', 'oktober', 'november', 'dezember'
];

/** German labels for LOGA3 UI automation (must stay German). */
const MONTH_LABELS = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
];

function getDownloadsDir() {
    if (process.env.LOGA3_DOWNLOADS_DIR) {
        return path.resolve(process.env.LOGA3_DOWNLOADS_DIR);
    }

    const projectDownloads = path.join(PROJECT_ROOT, 'downloads');
    if (!fs.existsSync(projectDownloads)) {
        fs.mkdirSync(projectDownloads, { recursive: true });
    }
    return projectDownloads;
}

function getLogsDir() {
    if (process.env.LOGA3_LOGS_DIR) {
        return path.resolve(process.env.LOGA3_LOGS_DIR);
    }

    const projectLogs = path.join(PROJECT_ROOT, 'logs');
    if (!fs.existsSync(projectLogs)) {
        fs.mkdirSync(projectLogs, { recursive: true });
    }
    return projectLogs;
}

function normalizeName(value) {
    return value.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
}

function matchesMonthFile(filename, monthName, year) {
    const base = normalizeName(path.basename(filename, path.extname(filename)));
    const month = normalizeName(monthName);
    const patterns = [
        `${month}_${year}`,
        `loga3_${month}_${year}`,
        `zeitprotokoll_${month}_${year}`,
    ];
    return patterns.some((pattern) => base.includes(pattern));
}

function scanYear(downloadsDir, year) {
    let files = [];
    try {
        files = fs.readdirSync(downloadsDir);
    } catch {
        return { year, months: [], missingCount: 12, presentCount: 0 };
    }

    const pdfFiles = files.filter((file) => file.toLowerCase().endsWith('.pdf'));
    const noPlanMarkers = files.filter((file) => file.toLowerCase().endsWith('.noplan'));

    const labels = monthLabels();
    const months = MONTH_NAMES.map((monthName, index) => {
        const match = pdfFiles.find((file) => matchesMonthFile(file, monthName, year));
        const noPlan = !match && noPlanMarkers.some((file) => {
            const base = normalizeName(path.basename(file, path.extname(file)));
            return base === `${normalizeName(monthName)}_${year}`;
        });
        return {
            month: index + 1,
            label: labels[index],
            key: `${monthName}_${year}`,
            present: Boolean(match),
            noPlan,
            file: match || null,
        };
    });

    const presentCount = months.filter((month) => month.present).length;
    const noPlanCount = months.filter((month) => month.noPlan).length;

    return {
        year,
        downloadsDir,
        months,
        presentCount,
        noPlanCount,
        missingCount: 12 - presentCount - noPlanCount,
    };
}

function getAvailableYears() {
    const current = new Date().getFullYear();
    return [current - 1, current, current + 1];
}

/**
 * Last N calendar months including the current month, oldest first.
 * Example (Jul 2026, n=3): May 2026 → Jun 2026 → Jul 2026
 */
function getLastNMonths(count, referenceDate = new Date()) {
    const n = Math.max(1, Math.min(36, Number(count) || 3));
    const targets = [];
    const cursor = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);

    for (let i = 0; i < n; i++) {
        targets.push({
            month: cursor.getMonth() + 1,
            year: cursor.getFullYear(),
        });
        cursor.setMonth(cursor.getMonth() - 1);
    }

    return targets.reverse();
}

/**
 * Next N calendar months after the current month, oldest first.
 * Example (Jul 2026, n=3): Aug 2026 → Sep 2026 → Oct 2026
 */
function getNextNMonths(count, referenceDate = new Date()) {
    const n = Math.max(1, Math.min(36, Number(count) || 3));
    const targets = [];
    const cursor = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 1);

    for (let i = 0; i < n; i++) {
        targets.push({
            month: cursor.getMonth() + 1,
            year: cursor.getFullYear(),
        });
        cursor.setMonth(cursor.getMonth() + 1);
    }

    return targets;
}

/**
 * Current month, then the next N months, oldest first.
 * Example (4 Dec 2026, n=3): Dec 2026 → Jan 2027 → Feb 2027 → Mar 2027
 */
function getDailyMonths(nextCount, referenceDate = new Date()) {
    const current = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
    return [
        { month: current.getMonth() + 1, year: current.getFullYear() },
        ...getNextNMonths(nextCount, referenceDate),
    ];
}

/** LOGA3_HEADLESS=1|0 overrides config; else config.browser.headless; else false. */
function resolveHeadless(browserConfig = {}) {
    const env = process.env.LOGA3_HEADLESS;
    if (env === '1' || env === 'true') return true;
    if (env === '0' || env === 'false') return false;
    if (browserConfig.headless !== undefined) return Boolean(browserConfig.headless);
    return false;
}

module.exports = {
    PROJECT_ROOT,
    MONTH_NAMES,
    MONTH_LABELS,
    getDownloadsDir,
    getLogsDir,
    scanYear,
    getAvailableYears,
    getLastNMonths,
    getNextNMonths,
    getDailyMonths,
    resolveHeadless,
};
