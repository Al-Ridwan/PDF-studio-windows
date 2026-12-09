const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const PDFLib = require('pdf-lib');
const exporter = require('../src/pdf-exporter.js');
const fontUtils = require('../src/font-utils.js');
const proTools = require('../src/pro-tools.js');
const security = require('../src/pdf-security.js');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64'
);

test('UI & Menu Integrity: every getElementById in app.js exists in index.html and every main.js menu action is handled', () => {
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

  const htmlIds = new Set();
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    htmlIds.add(m[1]);
  }

  const missingIds = [];
  for (const m of appJs.matchAll(/document\.getElementById\(['"]([^'"]+)['"]\)/g)) {
    if (!htmlIds.has(m[1])) missingIds.push(m[1]);
  }
  assert.deepEqual(missingIds, [], 'Found getElementById calls missing from index.html: ' + missingIds.join(', '));

  const missingActions = [];
  for (const m of mainJs.matchAll(/sendMenuAction\(['"]([^'"]+)['"]\)/g)) {
    const action = m[1];
    if (!appJs.includes("action === '" + action + "'")) {
      missingActions.push(action);
    }
  }
  assert.deepEqual(missingActions, [], 'Found main.js menu actions unhandled in app.js: ' + missingActions.join(', '));
});

test('Stress: 50-page PDF export with mixed vector fonts, Unicode fallback, watermarks, headers, redaction, cropping, and metadata', async () => {
  const srcDoc = await PDFLib.PDFDocument.create();
  const stdFont = await srcDoc.embedFont(PDFLib.StandardFonts.Helvetica);
  for (let i = 0; i < 50; i++) {
    const p = srcDoc.addPage([612, 792]);
    p.drawText('Source Page ' + (i + 1) + (i === 5 ? ' SECRET_TOKEN_998877' : ''), {
      x: 50,
      y: 720,
      size: 14,
      font: stdFont
    });
  }
  const srcBytes = await srcDoc.save();
  const sourcePdfStore = new Map([['big_src', srcBytes]]);

  const pages = [];
  for (let i = 0; i < 50; i++) {
    const elements = [
      proTools.buildWatermarkElement({ w: 612, h: 792 }, { text: 'CONFIDENTIAL' }),
      proTools.buildHeaderFooterElement({ w: 612, h: 792 }, i, 50, { template: 'Page {n} of {total}' }),
      {
        id: 't_' + i,
        type: 'text',
        x: 50,
        y: 120,
        w: 400,
        h: 40,
        text: i === 10 ? 'Unicode emoji fallback test 🚀🔥' : 'Vector Note on page ' + (i + 1),
        fontSize: 13,
        fontFamily: i % 3 === 0 ? '"Times New Roman", serif' : (i % 3 === 1 ? '"Consolas", monospace' : '"Calibri", sans-serif'),
        bold: i % 2 === 0,
        italic: i % 4 === 0,
        color: '#1e293b',
        align: i % 3 === 0 ? 'center' : (i % 3 === 1 ? 'right' : 'left'),
        opacity: 1
      }
    ];
    if (i === 5) {
      elements.unshift({ id: 'redact_5', type: 'redact', x: 40, y: 50, w: 300, h: 40, fillColor: '#000000' });
    }
    pages.push({
      id: 'pg_' + i,
      width: 612,
      height: 792,
      rotation: 0,
      sourcePdfId: 'big_src',
      sourcePageIndex: i,
      crop: i === 2 ? { top: 36, right: 36, bottom: 36, left: 36 } : null,
      elements
    });
  }

  let rasterFallbackCount = 0;
  const start = Date.now();
  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    sourcePdfStore,
    PDFLib,
    trueRedaction: true,
    metadata: {
      title: 'Stress Test 50-Page PDF',
      author: 'PDF Studio QA',
      subject: 'Automated Stress Test',
      keywords: 'stress, vector, redaction'
    },
    renderLayerToBytes: () => {
      rasterFallbackCount++;
      return { bytes: TINY_PNG, format: 'png' };
    }
  });
  const elapsedMs = Date.now() - start;

  assert.equal(stats.pageCount, 50);
  assert.equal(stats.redactedPages, 1);
  assert.equal(stats.croppedPages, 1);
  // 50 watermarks + 50 footers + 49 WinAnsi vector texts = 149 (1 emoji text safely fell back to raster)
  assert.equal(stats.vectorTextCount, 149);
  assert.ok(rasterFallbackCount >= 2, 'Expected raster calls for redacted page and emoji fallback');
  assert.ok(elapsedMs < 15000, 'Expected 50-page export under 15s, took ' + elapsedMs + 'ms');

  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  assert.equal(outDoc.getPageCount(), 50);
  assert.equal(outDoc.getTitle(), 'Stress Test 50-Page PDF');
  assert.equal(outDoc.getAuthor(), 'PDF Studio QA');
  const cropBox = outDoc.getPage(2).getCropBox();
  assert.equal(cropBox.width, 612 - 72);
  assert.equal(cropBox.height, 792 - 72);

  // Verify true redaction stripped SECRET_TOKEN_998877 from page 6
  const uncompressed = Buffer.from(await outDoc.save({ useObjectStreams: false })).toString('latin1');
  assert.equal(uncompressed.includes('SECRET_TOKEN_998877'), false, 'Redacted secret leaked into exported PDF!');
});

test('Stress: Full-Text Search across 50 pages', () => {
  const pages = [];
  for (let i = 0; i < 50; i++) {
    pages.push({
      pdfTextBlocks: [
        { x: 10, y: 10, w: 150, h: 14, text: 'Invoice #' + (1000 + i) + ' Subtotal', edited: i % 10 === 0 },
        { x: 10, y: 30, w: 150, h: 14, text: 'Standard Terms & Conditions', edited: false }
      ],
      elements: [
        { id: 'e_' + i, type: 'text', x: 20, y: 80, w: 180, h: 20, text: i % 5 === 0 ? 'Approved Invoice' : 'Notes' }
      ]
    });
  }
  const matches = proTools.findTextMatches(pages, 'invoice');
  // 45 un-edited PDF blocks + 10 user text elements = 55 matches
  assert.equal(matches.length, 55);
});

test('Stress: Interactive AcroForms full export round-trip (Text, CheckBox, Dropdown, Radio)', async () => {
  const srcDoc = await PDFLib.PDFDocument.create();
  const p = srcDoc.addPage([612, 792]);
  const form = srcDoc.getForm();

  const tf = form.createTextField('applicant_name');
  tf.addToPage(p, { x: 50, y: 700, width: 200, height: 22 });

  const cb = form.createCheckBox('is_verified');
  cb.addToPage(p, { x: 50, y: 660, width: 18, height: 18 });

  const dd = form.createDropdown('plan_tier');
  dd.addOptions(['Starter', 'Pro', 'Enterprise']);
  dd.addToPage(p, { x: 50, y: 610, width: 150, height: 22 });

  const rg = form.createRadioGroup('billing_cycle');
  rg.addOptionToPage('Monthly', p, { x: 50, y: 560, width: 16, height: 16 });
  rg.addOptionToPage('Annual', p, { x: 120, y: 560, width: 16, height: 16 });

  const srcBytes = await srcDoc.save();
  const fields = await proTools.extractAcroFormFields(srcBytes, PDFLib);
  assert.equal(fields.length, 4);

  const sourcePdfStore = new Map([['form_pdf', srcBytes]]);
  const formValuesBySource = new Map([
    ['form_pdf', {
      applicant_name: 'Alex Rivera',
      is_verified: true,
      plan_tier: 'Enterprise',
      billing_cycle: 'Annual'
    }]
  ]);

  const { pdfBytes } = await exporter.exportDocumentToPdfBytes({
    pages: [{ id: 'p1', width: 612, height: 792, rotation: 0, sourcePdfId: 'form_pdf', sourcePageIndex: 0, elements: [] }],
    sourcePdfStore,
    formValuesBySource,
    applyFormValues: proTools.applyAcroFormValues,
    PDFLib
  });

  // Verify the exported PDF retains the filled values as real readable text using PDF.js!
  const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes), verbosity: 0 });
  const renderedDoc = await loadingTask.promise;
  assert.equal(renderedDoc.numPages, 1);
  const renderedPage = await renderedDoc.getPage(1);
  const tc = await renderedPage.getTextContent();
  const extractedText = tc.items.map((it) => it.str).join(' ');
  assert.ok(extractedText.includes('Alex Rivera'), 'Expected PDF.js to read "Alex Rivera", got: ' + extractedText);
  assert.ok(extractedText.includes('Enterprise'), 'Expected PDF.js to read "Enterprise", got: ' + extractedText);
});

test('Stress: Font Recognition across 12 real-world PostScript PDF font names + Windows system font scan', () => {
  const cases = [
    ['BCDEEE+Calibri-Bold', 'Calibri', true, false],
    ['ABCDEF+TimesNewRomanPS-ItalicMT', 'Times New Roman', false, true],
    ['XYZABC+Arial-BoldItalicMT', 'Arial', true, true],
    ['QWERTY+HelveticaNeue-Bold', 'Helvetica Neue', true, false],
    ['ASDFGH+CourierNewPSMT', 'Courier New', false, false],
    ['ZXCVBN+Garamond', 'Garamond', false, false],
    ['MNBVCX+SegoeUI-Semibold', 'Segoe UI', true, false],
    ['POIUYT+OpenSans-Regular', 'Open Sans', false, false],
    ['LKJHGF+Georgia-Italic', 'Georgia', false, true],
    ['YUIOPL+TrebuchetMS-Bold', 'Trebuchet MS', true, false],
    ['F1', 'Arial', false, false],
    ['g_d0_f3', 'Times New Roman', false, false]
  ];
  for (const [raw, expectedFam, expBold, expItalic] of cases) {
    const style = raw === 'g_d0_f3' ? 'serif' : 'sans-serif';
    const parsed = fontUtils.parsePdfFontName(raw, style, 'g_d0_f1');
    assert.equal(parsed.familyName, expectedFam, 'Failed familyName for ' + raw);
    assert.equal(parsed.bold, expBold, 'Failed bold for ' + raw);
    assert.equal(parsed.italic, expItalic, 'Failed italic for ' + raw);
  }

  const sysFonts = fontUtils.scanSystemFontsNode(fs, path);
  assert.ok(sysFonts.length >= 20, 'Expected at least 20 installed Windows fonts, got ' + sysFonts.length);
});

test('Stress: End-to-end Windows Offline OCR via temp-extracted script (matching packaged ASAR flow)', { skip: process.platform !== 'win32' }, () => {
  const root = path.resolve(__dirname, '..');
  const runId = 'stress-' + Date.now();
  const tmpImg = path.join(os.tmpdir(), 'pdf-studio-' + runId + '.png');
  const tmpScript = path.join(os.tmpdir(), 'pdf-studio-' + runId + '.ps1');

  // Generate a multi-line PNG image with crisp text
  const genCmd = [
    'Add-Type -AssemblyName System.Drawing;',
    '$bmp = New-Object System.Drawing.Bitmap(640, 220);',
    '$g = [System.Drawing.Graphics]::FromImage($bmp);',
    '$g.Clear([System.Drawing.Color]::White);',
    '$f = New-Object System.Drawing.Font("Arial", 26);',
    '$g.DrawString("PDF Studio Pro OCR", $f, [System.Drawing.Brushes]::Black, 24, 30);',
    '$g.DrawString("Invoice Total 4500 USD", $f, [System.Drawing.Brushes]::Black, 24, 110);',
    '$bmp.Save("' + tmpImg.replace(/\\/g, '\\\\') + '", [System.Drawing.Imaging.ImageFormat]::Png);',
    '$g.Dispose(); $bmp.Dispose();'
  ].join(' ');

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', genCmd]);
    const scriptContent = fs.readFileSync(path.join(root, 'src', 'ocr-win.ps1'), 'utf8');
    fs.writeFileSync(tmpScript, scriptContent, 'utf8');

    const stdout = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpScript, '-ImagePath', tmpImg],
      { encoding: 'utf8', timeout: 30000 }
    );
    const lines = JSON.parse(stdout.trim());
    assert.ok(Array.isArray(lines) && lines.length >= 2, 'Expected at least 2 OCR lines, got: ' + stdout);
    const combined = lines.map((l) => l.text).join(' ').toLowerCase();
    assert.ok(combined.includes('pdf studio'), 'Expected OCR to recognize "PDF Studio", got: ' + combined);
    assert.ok(combined.includes('4500'), 'Expected OCR to recognize "4500", got: ' + combined);
    for (const ln of lines) {
      assert.ok(ln.w > 0 && ln.h > 0, 'Expected positive bounding box dimensions');
    }
  } finally {
    if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg);
    if (fs.existsSync(tmpScript)) fs.unlinkSync(tmpScript);
  }
});

test('Stress: Crop margin clamping prevents invalid/negative dimensions', () => {
  const clamped = proTools.normalizeCropMargins({ w: 612, h: 792 }, { top: 500, bottom: 500, left: 400, right: 400 });
  assert.ok(612 - clamped.left - clamped.right >= 72, 'Remaining width must be >= 72pt');
  assert.ok(792 - clamped.top - clamped.bottom >= 72, 'Remaining height must be >= 72pt');
});

test('Smart Alignment & Auto-Margin Guides snap to page center, margins, and sibling elements', () => {
  const pageSize = { w: 612, h: 792 };

  // 1. Snap to horizontal page center (center = 306; box width = 100 -> x = 256)
  const centerSnap = proTools.computeSmartGuides({ x: 258, y: 200, w: 100, h: 40 }, pageSize, [], 5);
  assert.equal(centerSnap.dx, -2);
  assert.ok(centerSnap.guides.some((g) => g.axis === 'x' && g.kind === 'center' && g.pos === 306));

  // 2. Snap to 1.0" left margin (72pt) and 0.5" top margin (36pt)
  const marginSnap = proTools.computeSmartGuides({ x: 75, y: 34, w: 120, h: 30 }, pageSize, [], 5);
  assert.equal(marginSnap.dx, -3);
  assert.equal(marginSnap.dy, 2);
  assert.ok(marginSnap.guides.some((g) => g.axis === 'x' && g.kind === 'margin' && g.label === '1.0" Margin'));
  assert.ok(marginSnap.guides.some((g) => g.axis === 'y' && g.kind === 'margin' && g.label === '0.5" Margin'));

  // 3. Snap to sibling element left edge (x = 180)
  const siblingSnap = proTools.computeSmartGuides(
    { x: 183, y: 300, w: 90, h: 30 },
    pageSize,
    [{ x: 180, y: 120, w: 140, h: 25 }],
    5
  );
  assert.equal(siblingSnap.dx, -3);
  assert.ok(siblingSnap.guides.some((g) => g.axis === 'x' && g.kind === 'align' && g.pos === 180));

  // 4. No snap when far from all guides
  const freeMove = proTools.computeSmartGuides({ x: 140, y: 240, w: 80, h: 30 }, pageSize, [], 5);
  assert.equal(freeMove.dx, 0);
  assert.equal(freeMove.dy, 0);
  assert.equal(freeMove.guides.length, 0);
});

test('Conversion Suite: PDF to Word (.doc), HTML, Plain Text, and Text-to-PDF pagination', async () => {
  const samplePages = [
    {
      pdfTextBlocks: [{ x: 40, y: 50, w: 200, h: 16, text: 'Executive Summary', edited: false }],
      elements: [{ id: 'e1', type: 'text', x: 40, y: 90, w: 300, h: 20, text: 'Revenue grew 42% in Q4.' }]
    },
    {
      pdfTextBlocks: [{ x: 40, y: 50, w: 200, h: 16, text: 'Appendix A', edited: false }],
      elements: []
    }
  ];

  const txt = proTools.exportPagesToPlainText(samplePages);
  assert.ok(txt.includes('Executive Summary'));
  assert.ok(txt.includes('Revenue grew 42% in Q4.'));
  assert.ok(txt.includes('--- Page 2 ---'));

  const wordDoc = proTools.exportPagesToWordDoc(samplePages, 'Q4 Report');
  assert.ok(wordDoc.includes('urn:schemas-microsoft-com:office:word'));
  assert.ok(wordDoc.includes('page-break-before:always'));
  assert.ok(wordDoc.includes('Executive Summary'));

  const html = proTools.exportPagesToHtml(samplePages, 'Q4 Report');
  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(html.includes('Appendix A'));

  // Convert 90 lines of text into paginated vector PDF pages (42 lines/page -> 3 pages)
  const longText = Array.from({ length: 90 }, (_, i) => 'Line ' + (i + 1) + ' content').join('\n');
  const genPages = proTools.buildTextPagesFromString(longText);
  assert.equal(genPages.length, 3);
  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({ pages: genPages, PDFLib });
  assert.equal(stats.pageCount, 3);
  assert.equal(stats.vectorTextCount, 3);
  const outDoc = await PDFLib.PDFDocument.load(pdfBytes);
  assert.equal(outDoc.getPageCount(), 3);

  // Verify Word-to-PDF script exists
  const root = path.resolve(__dirname, '..');
  assert.ok(fs.existsSync(path.join(root, 'src', 'word-to-pdf-win.ps1')), 'Expected src/word-to-pdf-win.ps1');
});

test('Enterprise Security: RC4-128 password-encrypted PDF blocks wrong password and unlocks with correct password in PDF.js', async () => {
  const pages = [
    {
      id: 'sec_1',
      width: 612,
      height: 792,
      rotation: 0,
      elements: [
        {
          id: 't1',
          type: 'text',
          x: 60,
          y: 80,
          w: 320,
          h: 30,
          text: 'Confidential Encrypted Payload',
          fontSize: 16,
          fontFamily: '"Helvetica", sans-serif',
          color: '#111827',
          bold: true
        }
      ]
    }
  ];

  const { pdfBytes, stats } = await exporter.exportDocumentToPdfBytes({
    pages,
    PDFLib,
    encryption: { userPassword: 'MySecretPassword123!', ownerPassword: 'OwnerKey456!' },
    securityModule: security
  });

  assert.equal(stats.encrypted, true);

  const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');

  // 1. Opening WITHOUT password MUST fail with PasswordException
  let failedWithoutPassword = false;
  try {
    await pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes), verbosity: 0 }).promise;
  } catch (err) {
    failedWithoutPassword = err && err.name === 'PasswordException';
  }
  assert.equal(failedWithoutPassword, true, 'Encrypted PDF must reject opening without password');

  // 2. Opening WITH correct password MUST succeed and decrypt the text cleanly!
  const unlocked = await pdfjsLib.getDocument({
    data: new Uint8Array(pdfBytes),
    password: 'MySecretPassword123!',
    verbosity: 0
  }).promise;
  assert.equal(unlocked.numPages, 1);
  const page = await unlocked.getPage(1);
  const tc = await page.getTextContent();
  const text = tc.items.map((it) => it.str).join(' ');
  assert.ok(text.includes('Confidential Encrypted Payload'), 'Expected decrypted text, got: ' + text);
});

test('Legal Bates Numbering & Digital Signature Fingerprint', () => {
  assert.equal(proTools.formatBatesNumber(0, { prefix: 'CASE-', startNumber: 1, digits: 6 }), 'CASE-000001');
  assert.equal(proTools.formatBatesNumber(41, { prefix: 'EXH-', startNumber: 100, digits: 5, suffix: '-A' }), 'EXH-00141-A');
  const bEl = proTools.buildBatesElement({ w: 612, h: 792 }, 2, { prefix: 'DOC-', startNumber: 1, digits: 4 });
  assert.equal(bEl.text, 'DOC-0003');
  assert.equal(bEl.isBates, true);

  const fp = security.computeShortFingerprint('Contract|5|Alex Morgan');
  assert.equal(fp.length, 16);
  assert.match(fp, /^[0-9A-F]{16}$/);
});
