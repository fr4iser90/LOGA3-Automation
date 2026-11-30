/**
 * PDF text extraction for the headless sync job.
 * Same line grouping as converter/src/pdfText.js (PDF.js 3.11).
 * isEvalSupported is off so a PDF cannot run embedded JavaScript.
 */
const path = require('path');

let pdfjsLib = null;

function loadPdfjs() {
    if (pdfjsLib) return pdfjsLib;
    // Text extraction does not render. Stubs skip the optional canvas polyfill.
    if (!globalThis.DOMMatrix) globalThis.DOMMatrix = class DOMMatrix {};
    if (!globalThis.Path2D) globalThis.Path2D = class Path2D {};
    pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
    return pdfjsLib;
}

function asUint8Array(buffer) {
    if (Buffer.isBuffer(buffer)) return new Uint8Array(buffer);
    if (buffer instanceof ArrayBuffer) return new Uint8Array(buffer);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function standardFontDataUrl() {
    const dir = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts');
    return dir.endsWith(path.sep) ? dir : dir + path.sep;
}

/**
 * @param {Buffer|Uint8Array|ArrayBuffer} buffer
 * @returns {Promise<string>}
 */
async function extractTextFromPdfBuffer(buffer) {
    const pdfjs = loadPdfjs();
    const data = asUint8Array(buffer);
    const pdf = await pdfjs.getDocument({
        data,
        disableWorker: true,
        isEvalSupported: false,
        standardFontDataUrl: standardFontDataUrl(),
        verbosity: 0,
    }).promise;

    let pdfText = '';
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        let pageText = '';
        try {
            const textContent = await page.getTextContent();
            if (textContent.items.length > 0) {
                let lastY = null;
                const line = [];
                const lines = [];
                textContent.items.forEach((item) => {
                    if (lastY !== null && Math.abs(item.transform[5] - lastY) > 2) {
                        lines.push(line.join(' '));
                        line.length = 0;
                    }
                    line.push(item.str);
                    lastY = item.transform[5];
                });
                if (line.length) lines.push(line.join(' '));
                pageText = lines.join('\n');
            }
        } catch (error) {
            console.warn('Fehler bei Extraktion auf Seite', pageNum, error.message || error);
        }
        pdfText += (pdfText ? '\n' : '') + pageText;
    }
    return pdfText;
}

module.exports = {
    extractTextFromPdfBuffer,
};
