const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PDFLib = require('pdf-lib');
const exporter = require('../src/pdf-exporter.js');
const fontUtils = require('../src/font-utils.js');
const proTools = require('../src/pro-tools.js');

// Minimal valid 1x1 white PNG (used as mock raster layer in Node tests)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64'
);

test('hexToRgb parses 6-digit, 3-digit, and invalid hex values', () => {
  assert.deepEqual(exporter.hexToRgb('#ff0000'), { r: 1, g: 0, b: 0 });
  assert.deepEqual(exporter.hexToRgb('#0f0'), { r: 0, g: 1, b: 0 });
  const fallback = exporter.hexToRgb('not-a-color');
  assert.equal(Math.round(fallback.r * 255), 0x11);
  assert.equal(Math.round(fallback.g * 255), 0x18);
  assert.equal(Math.round(fallback.b * 255), 0x27);
});

test('resolveStandardFont maps font families and bold/italic styles', () => {
  const { StandardFonts } = PDFLib;
  assert.equal(exporter.resolveStandardFont('system-ui, sans-serif', false, false, StandardFonts), StandardFonts.Helvetica);
  assert.equal(exporter.resolveStandardFont('system-ui, sans-serif', true, true, StandardFonts), StandardFonts.HelveticaBoldOblique);
  assert.equal(exporter.resolveStandardFont('Georgia, serif', true, false, StandardFonts), StandardFonts.TimesRomanBold);
  assert.equal(exporter.resolveStandardFont('Consolas, monospace', false, true, StandardFonts), StandardFonts.CourierOblique);
});

test('exportDocumentToPdfBytes embeds native vector text on original PDF pages', async () => {
  const srcDoc = await PDFLib.PDFDocument.create();
  const srcPage = srcDoc.addPage([612, 792]);
  const font = await srcDoc.embedFont(PDFLib.StandardFonts.Helvetica);
  srcPage.drawText('Original Document Text', { x: 50, y: 700, size: 16, font });
  const srcBytes = await srcDoc.save();

  const sourcePdfStore = new Map([['src_1', srcBytes]]);
  const pages = [
    {
      id: 'pg_1',
      width: 612,
      height: 792,
      rotation: 0,
      sourcePdfId: 'src_1',
      sourcePageIndex: 0,
      elements: [
        {
          id: 't1',
          type: 'text',
          x: 60,
          y: 120,
          w: 300,
          h: 40,
          text: 'Added Vector Annotation',
          fontSize: 16,
          fontFamily: 'system-ui, sans-serif',
          color: '#1d4ed8',
          bold: true,
          italic: false,
          align: 'left',
          opacity: 1
        }
      ]
    }
  ];

  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    sourcePdfStore,
    PDFLib,
    trueRedaction: true,
    renderLayerToBytes: () => ({ bytes: TINY_PNG, format: 'png' })
  });

  assert.equal(stats.pageCount, 1);
  assert.equal(stats.vectorTextCount, 1);
  assert.equal(stats.redactedPages, 0);

  // Verify the exported PDF is valid and contains the vector text font object
  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  assert.equal(outDoc.getPageCount(), 1);
  const uncompressed = Buffer.from(await outDoc.save({ useObjectStreams: false })).toString('latin1');
  assert.ok(uncompressed.includes('Helvetica-Bold'), 'Expected embedded Helvetica-Bold font for vector text');
});

test('exportDocumentToPdfBytes permanently flattens pages with redact boxes (true redaction)', async () => {
  const srcDoc = await PDFLib.PDFDocument.create();
  const srcPage = srcDoc.addPage([612, 792]);
  const font = await srcDoc.embedFont(PDFLib.StandardFonts.Helvetica);
  srcPage.drawText('TOP SECRET SSN 123-45-6789', { x: 50, y: 700, size: 14, font });
  const srcBytes = await srcDoc.save();

  const sourcePdfStore = new Map([['src_secret', srcBytes]]);
  let renderCalls = 0;

  const pages = [
    {
      id: 'pg_secret',
      width: 612,
      height: 792,
      rotation: 0,
      sourcePdfId: 'src_secret',
      sourcePageIndex: 0,
      elements: [
        { id: 'r1', type: 'redact', x: 40, y: 70, w: 260, h: 30, fillColor: '#000000' },
        { id: 't_after', type: 'text', x: 50, y: 200, w: 240, h: 30, text: 'REDACTED COPY', fontSize: 14 }
      ]
    }
  ];

  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    sourcePdfStore,
    PDFLib,
    trueRedaction: true,
    renderLayerToBytes: (_pg, opts) => {
      renderCalls++;
      assert.equal(opts.includeBackground, true);
      return { bytes: TINY_PNG, format: 'png' };
    }
  });

  assert.equal(stats.redactedPages, 1);
  assert.equal(stats.vectorTextCount, 1);
  assert.equal(renderCalls, 1);

  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  assert.equal(outDoc.getPageCount(), 1);
  // Original uncompressed text stream from srcDoc should NOT be copied into outDoc
  const rawPdf = Buffer.from(pdfBytes).toString('latin1');
  assert.equal(rawPdf.includes('TOP SECRET SSN'), false, 'Redacted source text must not leak into exported PDF');
});

test('Electron main.js has sandbox enabled and index.html loads modular assets', () => {
  const root = path.resolve(__dirname, '..');
  const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.match(mainJs, /sandbox:\s*true/);
  assert.match(mainJs, /contextIsolation:\s*true/);
  assert.match(mainJs, /nodeIntegration:\s*false/);
  assert.match(indexHtml, /href="\.\/styles\/app\.css"/);
  assert.match(indexHtml, /src="\.\/src\/font-utils\.js"/);
  assert.match(indexHtml, /src="\.\/src\/pdf-exporter\.js"/);
  assert.match(indexHtml, /src="\.\/src\/app\.js"/);
  assert.equal(pkg.version, '1.1.0');
});

test('parsePdfFontName recognizes subsetted PDF fonts, bold/italic, and preserves loadedName', () => {
  const calibriBold = fontUtils.parsePdfFontName('BCDEEE+Calibri-Bold', 'sans-serif', 'g_d0_f1');
  assert.equal(calibriBold.familyName, 'Calibri');
  assert.equal(calibriBold.bold, true);
  assert.equal(calibriBold.italic, false);
  assert.equal(calibriBold.cssFontFamily, '"g_d0_f1", "Calibri", sans-serif');

  const timesItalic = fontUtils.parsePdfFontName('XYZABC+TimesNewRomanPS-BoldItalicMT', 'serif', 'g_d0_f2');
  assert.equal(timesItalic.familyName, 'Times New Roman');
  assert.equal(timesItalic.bold, true);
  assert.equal(timesItalic.italic, true);
  assert.equal(timesItalic.genericFallback, 'serif');

  const garamond = fontUtils.parsePdfFontName('ABCDEF+Garamond', 'serif', null);
  assert.equal(garamond.familyName, 'Garamond');
  assert.equal(garamond.bold, false);
  assert.equal(garamond.italic, false);
});

test('scanSystemFontsNode discovers installed OS fonts cleanly', () => {
  const fonts = fontUtils.scanSystemFontsNode(fs, path);
  assert.ok(Array.isArray(fonts), 'Expected array of font family names');
  assert.ok(fonts.length > 0, 'Expected at least 1 installed system font');
});

test('parsePageRange parses ranges, single pages, and all', () => {
  assert.deepEqual(proTools.parsePageRange('1-3, 5', 6), [0, 1, 2, 4]);
  assert.deepEqual(proTools.parsePageRange('all', 3), [0, 1, 2]);
  assert.deepEqual(proTools.parsePageRange('4-2, 99', 5), [1, 2, 3]);
});

test('findTextMatches searches both original PDF text blocks and user text elements', () => {
  const pages = [
    {
      pdfTextBlocks: [
        { x: 10, y: 20, w: 100, h: 14, text: 'Quarterly Revenue Report', edited: false },
        { x: 10, y: 40, w: 100, h: 14, text: 'Edited old revenue', edited: true }
      ],
      elements: [
        { id: 't1', type: 'text', x: 50, y: 80, w: 120, h: 20, text: 'Updated Revenue Summary' }
      ]
    }
  ];
  const matches = proTools.findTextMatches(pages, 'revenue');
  assert.equal(matches.length, 2);
  assert.equal(matches[0].source, 'pdf');
  assert.equal(matches[1].source, 'element');
});

test('exportDocumentToPdfBytes supports page extraction, vector watermarks, and metadata', async () => {
  const pages = [
    {
      id: 'p1', width: 612, height: 792, rotation: 0,
      elements: [
        proTools.buildWatermarkElement({ w: 612, h: 792 }, { text: 'CONFIDENTIAL' }),
        proTools.buildHeaderFooterElement({ w: 612, h: 792 }, 0, 2, { template: 'Page {n} of {total}' })
      ]
    },
    { id: 'p2', width: 612, height: 792, rotation: 0, elements: [] }
  ];

  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    pageIndices: [0],
    PDFLib,
    metadata: { title: 'Board Deck', author: 'PDF Studio User', subject: 'Q4', keywords: 'finance, pro' }
  });

  assert.equal(stats.pageCount, 1);
  assert.equal(stats.vectorTextCount, 2);
  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  assert.equal(outDoc.getPageCount(), 1);
  assert.equal(outDoc.getTitle(), 'Board Deck');
  assert.equal(outDoc.getAuthor(), 'PDF Studio User');
  assert.equal(outDoc.getSubject(), 'Q4');
});

test('extractAcroFormFields and applyAcroFormValues round-trip native PDF form fields', async () => {
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  const nameField = form.createTextField('full_name');
  nameField.setText('');
  nameField.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
  const agreeBox = form.createCheckBox('agree_terms');
  agreeBox.addToPage(page, { x: 50, y: 660, width: 18, height: 18 });
  const rawBytes = await doc.save();

  const fields = await proTools.extractAcroFormFields(rawBytes, PDFLib);
  assert.equal(fields.length, 2);
  assert.equal(fields[0].name, 'full_name');
  assert.equal(fields[0].type, 'text');
  assert.equal(fields[1].name, 'agree_terms');
  assert.equal(fields[1].type, 'checkbox');

  const loaded = await PDFLib.PDFDocument.load(rawBytes);
  const applied = proTools.applyAcroFormValues(loaded, { full_name: 'Jordan Lee', agree_terms: true }, PDFLib);
  assert.equal(applied, 2);
  const filledBytes = await loaded.save();

  const reloadedFields = await proTools.extractAcroFormFields(filledBytes, PDFLib);
  assert.equal(reloadedFields[0].value, 'Jordan Lee');
  assert.equal(reloadedFields[1].value, true);
});

test('exportDocumentToPdfBytes applies page cropping to CropBox and MediaBox', async () => {
  const pages = [
    {
      id: 'p_crop',
      width: 612,
      height: 792,
      rotation: 0,
      crop: { top: 50, right: 40, bottom: 60, left: 30 },
      elements: []
    }
  ];

  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    PDFLib
  });

  assert.equal(stats.croppedPages, 1);
  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  const p = outDoc.getPage(0);
  const cropBox = p.getCropBox();
  assert.equal(cropBox.x, 30);
  assert.equal(cropBox.y, 60);
  assert.equal(cropBox.width, 612 - 30 - 40);
  assert.equal(cropBox.height, 792 - 50 - 60);
});

test('exportDocumentToPdfBytes supports compressed PDF export mode', async () => {
  let receivedOpts = null;
  const pages = [{ id: 'p_comp', width: 612, height: 792, rotation: 0, elements: [] }];

  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    PDFLib,
    compression: { enabled: true, scale: 1.0, quality: 0.5 },
    renderLayerToBytes: (_pg, opts) => {
      receivedOpts = opts;
      return { bytes: TINY_PNG, format: 'png' };
    }
  });

  assert.equal(stats.compressed, true);
  assert.equal(receivedOpts.scale, 1.0);
  assert.equal(receivedOpts.quality, 0.5);
  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  assert.equal(outDoc.getPageCount(), 1);
});

test('Windows offline OCR script exists and Multi-Tab UI is wired in index.html', () => {
  const root = path.resolve(__dirname, '..');
  assert.ok(fs.existsSync(path.join(root, 'src', 'ocr-win.ps1')), 'Expected src/ocr-win.ps1');
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(indexHtml, /id="docTabsBar"/);
  assert.match(indexHtml, /id="cropModal"/);
  assert.match(indexHtml, /id="compressModal"/);
  assert.match(indexHtml, /id="btnRunOcr"/);
});
