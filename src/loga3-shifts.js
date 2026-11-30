/**
 * Turn downloaded Zeitprotokoll PDFs into shift entries with the same
 * parser and mapping the GUI uses.
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { getDownloadsDir, scanYear } = require('./loga3-inventory');
const { loadSettings } = require('./loga3-settings');
const {
    resolveHospitalRoot,
    readHospitalAsset,
    loadUserMappingOverlay,
    mergeMapping,
} = require('./loga3-packs');
const { extractTextFromPdfBuffer } = require('./loga3-pdf-text');

function converterRoot() {
    const flat = path.join(__dirname, 'converter');
    if (fs.existsSync(path.join(flat, 'src', 'convert.js'))) return flat;
    return path.join(__dirname, '..', 'converter');
}

async function loadConverterFns() {
    const root = converterRoot();
    const parseMod = await import(pathToFileURL(path.join(root, 'src', 'convert.js')).href);
    const descMod = await import(pathToFileURL(path.join(root, 'src', 'eventDescription.js')).href);
    return {
        parseTimeSheet: parseMod.parseTimeSheet,
        buildEventDescription: descMod.buildEventDescription,
    };
}

async function loadParser(hospitalRoot) {
    const parserPath = path.join(hospitalRoot, 'parser.js');
    if (!fs.existsSync(parserPath)) {
        throw new Error(`Kein Parser in ${parserPath}`);
    }
    const mod = await import(pathToFileURL(parserPath).href);
    if (typeof mod.parseStElisabeth === 'function') return mod.parseStElisabeth;
    if (typeof mod.default === 'function') return mod.default;
    const fn = Object.values(mod).find((value) => typeof value === 'function');
    if (!fn) throw new Error(`Parser exportiert keine Funktion (${parserPath})`);
    return fn;
}

function resolveArea(config, groupId, areaId) {
    const group = (config.groups || []).find((item) => item.id === groupId);
    if (!group) throw new Error(`Berufsgruppe „${groupId}“ steht nicht in der Einrichtung.`);
    const area = (group.areas || []).find((item) => item.id === areaId);
    if (!area) throw new Error(`Bereich „${areaId}“ steht nicht in der Einrichtung.`);
    if (!area.mapping) throw new Error(`Bereich „${areaId}“ hat kein Mapping.`);
    return area;
}

function resolvePresetName(mapping, preferred, fallback) {
    const presets = mapping.presets || {};
    if (preferred && presets[preferred]) return preferred;
    if (fallback && presets[fallback]) return fallback;
    const first = Object.keys(presets)[0];
    if (first) return first;
    throw new Error('Das Mapping enthält kein Schicht-Preset.');
}

function listPdfPaths(downloadsDir, targets) {
    if (!fs.existsSync(downloadsDir)) return [];
    if (!targets || !targets.length) {
        return fs.readdirSync(downloadsDir)
            .filter((name) => name.toLowerCase().endsWith('.pdf'))
            .sort()
            .map((name) => path.join(downloadsDir, name));
    }
    const byYear = new Map();
    const picked = [];
    for (const target of targets) {
        if (!byYear.has(target.year)) byYear.set(target.year, scanYear(downloadsDir, target.year));
        const month = byYear.get(target.year).months.find((item) => item.month === target.month);
        if (month && month.file) picked.push(path.join(downloadsDir, month.file));
    }
    return picked;
}

/**
 * @param {{ downloadsDir?: string, targets?: {month:number,year:number}[], convert?: object }} [options]
 */
async function loadShiftEntries(options = {}) {
    const downloadsDir = options.downloadsDir || getDownloadsDir();
    const convert = options.convert || loadSettings().convert;
    const { parseTimeSheet, buildEventDescription } = await loadConverterFns();
    const rootDir = converterRoot();
    const { root } = resolveHospitalRoot(rootDir, convert.hospital);
    const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
    const area = resolveArea(config, convert.group, convert.area);
    const mappingRaw = JSON.parse(readHospitalAsset(rootDir, convert.hospital, area.mapping).content.toString('utf8'));
    const overlay = loadUserMappingOverlay(convert.hospital, convert.group, convert.area);
    const mapping = mergeMapping(mappingRaw, overlay);
    const preset = resolvePresetName(mapping, convert.preset, area.defaultPreset);
    const parserFn = await loadParser(root);

    const files = listPdfPaths(downloadsDir, options.targets);
    const entries = [];
    const failed = [];

    for (const file of files) {
        const name = path.basename(file);
        try {
            const text = await extractTextFromPdfBuffer(fs.readFileSync(file));
            if (!text.trim()) {
                failed.push(`${name}: kein lesbarer Text`);
                continue;
            }
            const parsed = parseTimeSheet(text, convert.group, convert.area, preset, mapping, parserFn);
            if (!parsed.entries || !parsed.entries.length) {
                failed.push(`${name}: keine Schichten erkannt`);
            } else {
                entries.push(...parsed.entries);
            }
        } catch (error) {
            failed.push(`${name}: ${error.message || error}`);
        }
    }

    if (failed.length) {
        throw new Error(failed.join('; '));
    }

    entries.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.start || '').localeCompare(String(b.start || '')));

    return {
        entries,
        files: files.map((file) => path.basename(file)),
        colors: mapping.colors || {},
        richEventDetails: Boolean(convert.richEventDetails),
        preset,
        describe: (entry) => buildEventDescription(entry, { richDetails: Boolean(convert.richEventDetails) }),
    };
}

module.exports = {
    converterRoot,
    loadConverterFns,
    listPdfPaths,
    loadShiftEntries,
    resolvePresetName,
};
