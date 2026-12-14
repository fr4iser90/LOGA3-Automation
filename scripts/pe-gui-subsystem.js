#!/usr/bin/env node
/**
 * Patch a Windows PE executable so it no longer opens a console window:
 * switches the PE subsystem from CONSOLE (3) to WINDOWS-GUI (2).
 *
 * Used for the packaged Loga3.exe so non-technical users do not see a
 * black terminal window next to the app. Child output is redirected to
 * logs/console.log by scripts/desktop-entry.js instead.
 *
 * Note: the PE checksum becomes stale; the Windows loader ignores it for
 * EXEs, and a later signtool run recomputes it.
 *
 * Usage: node scripts/pe-gui-subsystem.js <file.exe>
 */
const fs = require('fs');

const DOS_MAGIC = 0x5a4d; // 'MZ'
const PE_SIGNATURE = 0x00004550; // 'PE\0\0'
const SUBSYSTEM_CONSOLE = 3;
const SUBSYSTEM_GUI = 2;

function patchFile(file) {
    const buf = fs.readFileSync(file);
    if (buf.length < 0x40 || buf.readUInt16LE(0) !== DOS_MAGIC) {
        throw new Error(`Not a Windows executable (no MZ header): ${file}`);
    }
    const peOffset = buf.readUInt32LE(0x3c);
    if (peOffset + 24 + 70 > buf.length || buf.readUInt32LE(peOffset) !== PE_SIGNATURE) {
        throw new Error(`No PE header at 0x${peOffset.toString(16)}: ${file}`);
    }
    const optionalHeader = peOffset + 24;
    // Subsystem sits at offset 68 in both PE32 (0x10b) and PE32+ (0x20b).
    const subsystemOffset = optionalHeader + 68;
    const subsystem = buf.readUInt16LE(subsystemOffset);
    if (subsystem === SUBSYSTEM_GUI) {
        console.log(`Already GUI subsystem, nothing to do: ${file}`);
        return false;
    }
    if (subsystem !== SUBSYSTEM_CONSOLE) {
        throw new Error(`Unexpected subsystem ${subsystem} (expected console=3): ${file}`);
    }
    buf.writeUInt16LE(SUBSYSTEM_GUI, subsystemOffset);
    fs.writeFileSync(file, buf);
    console.log(`Patched ${file}: subsystem console -> GUI (no console window)`);
    return true;
}

if (require.main === module) {
    const target = process.argv[2];
    if (!target) {
        console.error('Usage: node scripts/pe-gui-subsystem.js <file.exe>');
        process.exit(1);
    }
    try {
        patchFile(target);
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}

module.exports = { patchFile };