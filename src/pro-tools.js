(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFStudioProTools = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function parsePageRange(rangeStr, totalPages) {
    const total = Math.max(0, Number(totalPages) || 0);
    if (total === 0) return [];
    const raw = String(rangeStr || '').trim().toLowerCase();
    if (!raw || raw === 'all' || raw === '*') {
      const all = [];
      for (let i = 0; i < total; i++) all.push(i);
      return all;
    }

    const indices = new Set();
    const parts = raw.split(',');
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i].trim();
      if (!part) continue;
      const dash = part.indexOf('-');
      if (dash !== -1) {
        const start = parseInt(part.slice(0, dash).trim(), 10);
        const end = parseInt(part.slice(dash + 1).trim(), 10);
        if (!isNaN(start) && !isNaN(end)) {
          const lo = Math.max(1, Math.min(start, end));
          const hi = Math.min(total, Math.max(start, end));
          for (let p = lo; p <= hi; p++) indices.add(p - 1);
        }
      } else {
        const single = parseInt(part, 10);
        if (!isNaN(single) && single >= 1 && single <= total) {
          indices.add(single - 1);
        }
      }
    }

    return Array.from(indices).sort(function (a, b) { return a - b; });
  }

  function findTextMatches(pages, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q || !Array.isArray(pages)) return [];
    const matches = [];

    for (let pi = 0; pi < pages.length; pi++) {
      const pg = pages[pi];
      if (!pg) continue;

      // Search original PDF text blocks (un-edited)
      const blocks = pg.pdfTextBlocks || [];
      for (let bi = 0; bi < blocks.length; bi++) {
        const blk = blocks[bi];
        if (!blk || blk.edited || !blk.text) continue;
        if (String(blk.text).toLowerCase().includes(q)) {
          matches.push({
            pageIndex: pi,
            x: blk.x,
            y: blk.y,
            w: blk.w,
            h: blk.h,
            text: blk.text,
            source: 'pdf'
          });
        }
      }

      // Search user-added / edited text elements
      const elements = pg.elements || [];
      for (let ei = 0; ei < elements.length; ei++) {
        const el = elements[ei];
        if (!el || el.type !== 'text' || !el.text) continue;
        if (String(el.text).toLowerCase().includes(q)) {
          matches.push({
            pageIndex: pi,
            x: el.x,
            y: el.y,
            w: el.w,
            h: el.h,
            text: el.text,
            source: 'element',
            elementId: el.id
          });
        }
      }
    }

    return matches;
  }

  function buildWatermarkElement(pageSize, opts, id) {
    const o = opts || {};
    return {
      id: id || ('wm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      type: 'watermark',
      isWatermark: true,
      text: String(o.text || 'CONFIDENTIAL'),
      x: 0,
      y: 0,
      w: pageSize.w,
      h: pageSize.h,
      fontSize: Number(o.fontSize) || 56,
      fontFamily: o.fontFamily || '"Helvetica", sans-serif',
      color: o.color || '#dc2626',
      opacity: o.opacity != null ? Number(o.opacity) : 0.18,
      rotation: o.rotation != null ? Number(o.rotation) : -35,
      bold: true,
      italic: false
    };
  }

  function buildHeaderFooterElement(pageSize, pageIndex, totalPages, opts, id) {
    const o = opts || {};
    const tpl = String(o.template || 'Page {n} of {total}');
    const rendered = tpl
      .replace(/\{n\}/gi, String(pageIndex + 1))
      .replace(/\{total\}/gi, String(totalPages));

    const pos = o.position || 'bottom-center';
    const fontSize = Number(o.fontSize) || 10;
    const marginX = 36;
    const marginY = 24;
    const boxW = Math.max(120, pageSize.w - marginX * 2);
    const boxH = Math.max(18, fontSize * 1.6);

    const isTop = pos.startsWith('top');
    let align = 'center';
    if (pos.endsWith('left')) align = 'left';
    else if (pos.endsWith('right')) align = 'right';

    return {
      id: id || ('hf_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      type: 'text',
      isHeaderFooter: true,
      x: marginX,
      y: isTop ? marginY : pageSize.h - marginY - boxH,
      w: boxW,
      h: boxH,
      text: rendered,
      fontSize: fontSize,
      fontFamily: o.fontFamily || '"Helvetica", sans-serif',
      color: o.color || '#4b5563',
      bold: false,
      italic: false,
      align: align,
      fillEnabled: false,
      fillColor: '#ffffff',
      opacity: 1
    };
  }

  async function extractAcroFormFields(pdfBytes, PDFLib) {
    if (!pdfBytes || !PDFLib || !PDFLib.PDFDocument) return [];
    try {
      const doc = await PDFLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const form = doc.getForm();
      const fields = form.getFields();
      const out = [];

      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        const name = f.getName();
        const readOnly = typeof f.isReadOnly === 'function' ? f.isReadOnly() : false;

        if (PDFLib.PDFTextField && f instanceof PDFLib.PDFTextField) {
          out.push({
            name: name,
            type: 'text',
            value: f.getText() || '',
            multiline: typeof f.isMultiline === 'function' ? f.isMultiline() : false,
            readOnly: readOnly
          });
        } else if (PDFLib.PDFCheckBox && f instanceof PDFLib.PDFCheckBox) {
          out.push({
            name: name,
            type: 'checkbox',
            value: f.isChecked(),
            readOnly: readOnly
          });
        } else if (PDFLib.PDFDropdown && f instanceof PDFLib.PDFDropdown) {
          const selected = f.getSelected();
          out.push({
            name: name,
            type: 'dropdown',
            value: selected && selected.length ? selected[0] : '',
            options: f.getOptions ? f.getOptions() : [],
            readOnly: readOnly
          });
        } else if (PDFLib.PDFRadioGroup && f instanceof PDFLib.PDFRadioGroup) {
          out.push({
            name: name,
            type: 'radio',
            value: f.getSelected() || '',
            options: f.getOptions ? f.getOptions() : [],
            readOnly: readOnly
          });
        }
      }
      return out;
    } catch (_e) {
      return [];
    }
  }

  function applyAcroFormValues(pdfDoc, formValues, PDFLib, options) {
    if (!pdfDoc || !formValues || !PDFLib) return 0;
    const keys = Object.keys(formValues);
    if (!keys.length) return 0;
    const shouldFlatten = !!(options && options.flatten);

    let applied = 0;
    try {
      const form = pdfDoc.getForm();
      for (let i = 0; i < keys.length; i++) {
        const name = keys[i];
        const val = formValues[name];
        let field;
        try {
          field = form.getField(name);
        } catch (_e) {
          continue;
        }
        if (PDFLib.PDFTextField && field instanceof PDFLib.PDFTextField) {
          field.setText(String(val == null ? '' : val));
          applied++;
        } else if (PDFLib.PDFCheckBox && field instanceof PDFLib.PDFCheckBox) {
          if (val) field.check();
          else field.uncheck();
          applied++;
        } else if (PDFLib.PDFDropdown && field instanceof PDFLib.PDFDropdown) {
          if (val) {
            field.select(String(val));
            applied++;
          }
        } else if (PDFLib.PDFRadioGroup && field instanceof PDFLib.PDFRadioGroup) {
          if (val) {
            field.select(String(val));
            applied++;
          }
        }
      }
      if (applied > 0) {
        if (typeof form.updateFieldAppearances === 'function') {
          try {
            form.updateFieldAppearances();
          } catch (_e) { /* some custom font fields may not support auto appearance update */ }
        }
        if (shouldFlatten && typeof form.flatten === 'function') {
          try {
            form.flatten();
          } catch (_e) { /* ignore flatten failure */ }
        }
      }
    } catch (_e) {
      return applied;
    }
    return applied;
  }

  function normalizeCropMargins(pageSize, crop) {
    if (!crop) return { top: 0, right: 0, bottom: 0, left: 0 };
    const maxW = Math.max(0, (pageSize.w || 612) - 72);
    const maxH = Math.max(0, (pageSize.h || 792) - 72);
    let left = Math.max(0, Number(crop.left) || 0);
    let right = Math.max(0, Number(crop.right) || 0);
    let top = Math.max(0, Number(crop.top) || 0);
    let bottom = Math.max(0, Number(crop.bottom) || 0);
    if (left + right > maxW) {
      const ratio = maxW / (left + right);
      left = Math.floor(left * ratio);
      right = Math.floor(right * ratio);
    }
    if (top + bottom > maxH) {
      const ratio = maxH / (top + bottom);
      top = Math.floor(top * ratio);
      bottom = Math.floor(bottom * ratio);
    }
    return { top: top, right: right, bottom: bottom, left: left };
  }

  function hasActiveCrop(crop) {
    return !!(crop && (crop.top > 0 || crop.right > 0 || crop.bottom > 0 || crop.left > 0));
  }

  const COMPRESSION_PRESETS = {
    light: { label: 'High Quality (Light)', scale: 1.75, quality: 0.84 },
    balanced: { label: 'Balanced (Recommended)', scale: 1.35, quality: 0.68 },
    smallest: { label: 'Smallest File (Email)', scale: 1.0, quality: 0.48 }
  };

  function computeSmartGuides(movingBounds, pageSize, otherBoundsList, snapTol) {
    const tol = snapTol != null ? Number(snapTol) : 5;
    const b = movingBounds;
    const pw = (pageSize && pageSize.w) || 612;
    const ph = (pageSize && pageSize.h) || 792;
    if (!b) return { dx: 0, dy: 0, guides: [] };

    const mLeft = b.x;
    const mRight = b.x + b.w;
    const mCenterX = b.x + b.w / 2;
    const mTop = b.y;
    const mBottom = b.y + b.h;
    const mCenterY = b.y + b.h / 2;

    const xTargets = [
      { pos: pw / 2, kind: 'center', label: 'Center', start: 0, end: ph },
      { pos: 36, kind: 'margin', label: '0.5" Margin', start: 0, end: ph },
      { pos: pw - 36, kind: 'margin', label: '0.5" Margin', start: 0, end: ph },
      { pos: 72, kind: 'margin', label: '1.0" Margin', start: 0, end: ph },
      { pos: pw - 72, kind: 'margin', label: '1.0" Margin', start: 0, end: ph }
    ];
    const yTargets = [
      { pos: ph / 2, kind: 'center', label: 'Middle', start: 0, end: pw },
      { pos: 36, kind: 'margin', label: '0.5" Margin', start: 0, end: pw },
      { pos: ph - 36, kind: 'margin', label: '0.5" Margin', start: 0, end: pw },
      { pos: 72, kind: 'margin', label: '1.0" Margin', start: 0, end: pw },
      { pos: ph - 72, kind: 'margin', label: '1.0" Margin', start: 0, end: pw }
    ];

    const others = Array.isArray(otherBoundsList) ? otherBoundsList : [];
    for (let i = 0; i < others.length; i++) {
      const ob = others[i];
      if (!ob) continue;
      const oLeft = ob.x;
      const oRight = ob.x + ob.w;
      const oCx = ob.x + ob.w / 2;
      const oTop = ob.y;
      const oBottom = ob.y + ob.h;
      const oCy = ob.y + ob.h / 2;

      const spanYStart = Math.min(mTop, oTop) - 10;
      const spanYEnd = Math.max(mBottom, oBottom) + 10;
      const spanXStart = Math.min(mLeft, oLeft) - 10;
      const spanXEnd = Math.max(mRight, oRight) + 10;

      xTargets.push({ pos: oLeft, kind: 'align', label: '', start: spanYStart, end: spanYEnd });
      xTargets.push({ pos: oRight, kind: 'align', label: '', start: spanYStart, end: spanYEnd });
      xTargets.push({ pos: oCx, kind: 'align', label: '', start: spanYStart, end: spanYEnd });

      yTargets.push({ pos: oTop, kind: 'align', label: '', start: spanXStart, end: spanXEnd });
      yTargets.push({ pos: oBottom, kind: 'align', label: '', start: spanXStart, end: spanXEnd });
      yTargets.push({ pos: oCy, kind: 'align', label: '', start: spanXStart, end: spanXEnd });
    }

    let bestDx = null;
    let bestXDist = tol + 0.001;
    let bestXGuide = null;
    const mXPoints = [
      { val: mLeft, edge: 'left' },
      { val: mCenterX, edge: 'center' },
      { val: mRight, edge: 'right' }
    ];

    for (let i = 0; i < xTargets.length; i++) {
      const t = xTargets[i];
      for (let j = 0; j < mXPoints.length; j++) {
        // Centerlines snap primarily to center; margins snap to edges
        if (t.kind === 'center' && mXPoints[j].edge !== 'center') continue;
        if (t.kind === 'margin' && mXPoints[j].edge === 'center') continue;
        const delta = t.pos - mXPoints[j].val;
        const dist = Math.abs(delta);
        if (dist < bestXDist) {
          bestXDist = dist;
          bestDx = delta;
          bestXGuide = { axis: 'x', pos: t.pos, start: t.start, end: t.end, kind: t.kind, label: t.label };
        }
      }
    }

    let bestDy = null;
    let bestYDist = tol + 0.001;
    let bestYGuide = null;
    const mYPoints = [
      { val: mTop, edge: 'top' },
      { val: mCenterY, edge: 'middle' },
      { val: mBottom, edge: 'bottom' }
    ];

    for (let i = 0; i < yTargets.length; i++) {
      const t = yTargets[i];
      for (let j = 0; j < mYPoints.length; j++) {
        if (t.kind === 'center' && mYPoints[j].edge !== 'middle') continue;
        if (t.kind === 'margin' && mYPoints[j].edge === 'middle') continue;
        const delta = t.pos - mYPoints[j].val;
        const dist = Math.abs(delta);
        if (dist < bestYDist) {
          bestYDist = dist;
          bestDy = delta;
          bestYGuide = { axis: 'y', pos: t.pos, start: t.start, end: t.end, kind: t.kind, label: t.label };
        }
      }
    }

    const guides = [];
    if (bestXGuide) guides.push(bestXGuide);
    if (bestYGuide) guides.push(bestYGuide);

    return {
      dx: bestDx != null ? bestDx : 0,
      dy: bestDy != null ? bestDy : 0,
      guides: guides
    };
  }

  function collectPageTextLines(page) {
    if (!page) return [];
    const items = [];
    const blocks = page.pdfTextBlocks || [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b || b.edited || !b.text) continue;
      items.push({ y: b.y || 0, x: b.x || 0, text: String(b.text) });
    }
    const els = page.elements || [];
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!el || el.type !== 'text' || !el.text || el.isHeaderFooter) continue;
      items.push({ y: el.y || 0, x: el.x || 0, text: String(el.text) });
    }
    items.sort(function (a, b) {
      if (Math.abs(a.y - b.y) > 8) return a.y - b.y;
      return a.x - b.x;
    });
    return items.map(function (it) { return it.text; });
  }

  function exportPagesToPlainText(pages) {
    if (!Array.isArray(pages)) return '';
    return pages.map(function (pg, idx) {
      const lines = collectPageTextLines(pg);
      const header = pages.length > 1 ? ('--- Page ' + (idx + 1) + ' ---\n') : '';
      return header + lines.join('\n');
    }).join('\n\n');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function exportPagesToHtml(pages, title) {
    const safeTitle = escapeHtml(title || 'Document');
    const sections = (pages || []).map(function (pg, idx) {
      const lines = collectPageTextLines(pg);
      const paras = lines.length
        ? lines.map(function (ln) { return '    <p>' + escapeHtml(ln).replace(/\n/g, '<br/>') + '</p>'; }).join('\n')
        : '    <p><em>(No extractable text on this page — run OCR first for scanned pages)</em></p>';
      return '  <section class="pdf-page" data-page="' + (idx + 1) + '">\n' + paras + '\n  </section>';
    }).join('\n  <hr class="page-break" />\n');

    return [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8" />',
      '  <title>' + safeTitle + '</title>',
      '  <style>',
      '    body { font-family: Calibri, Arial, sans-serif; max-width: 820px; margin: 36px auto; line-height: 1.5; color: #111827; padding: 0 24px; }',
      '    p { margin: 0 0 10px; }',
      '    .page-break { border: none; border-top: 1px dashed #cbd5e1; margin: 28px 0; page-break-after: always; }',
      '  </style>',
      '</head>',
      '<body>',
      sections,
      '</body>',
      '</html>'
    ].join('\n');
  }

  function exportPagesToWordDoc(pages, title) {
    const safeTitle = escapeHtml(title || 'Document');
    const bodyParts = (pages || []).map(function (pg, idx) {
      const lines = collectPageTextLines(pg);
      const paras = lines.length
        ? lines.map(function (ln) { return '<p style="margin:0 0 8pt 0;">' + escapeHtml(ln).replace(/\n/g, '<br/>') + '</p>'; }).join('\n')
        : '<p style="color:#6b7280;"><em>(Page ' + (idx + 1) + ' — image/scanned content; run OCR to extract text)</em></p>';
      return paras;
    }).join('\n<br clear="all" style="page-break-before:always" />\n');

    return [
      '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">',
      '<head><meta charset="utf-8"><title>' + safeTitle + '</title>',
      '<style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.4;color:#111827;}</style>',
      '</head><body>',
      bodyParts,
      '</body></html>'
    ].join('\n');
  }

  function buildTextPagesFromString(rawText, idFactory) {
    const makeId = typeof idFactory === 'function' ? idFactory : function (p) { return p + '_' + Math.random().toString(36).slice(2, 8); };
    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    const linesPerPage = 42;
    const pages = [];
    for (let i = 0; i < Math.max(1, lines.length); i += linesPerPage) {
      const chunk = lines.slice(i, i + linesPerPage).join('\n');
      pages.push({
        id: makeId('pg'),
        width: 612,
        height: 792,
        rotation: 0,
        bgType: 'blank',
        bgColor: '#ffffff',
        bgImageDataUrl: null,
        sourcePdfId: null,
        sourcePageIndex: null,
        pdfTextBlocks: [],
        elements: [{
          id: makeId('el'),
          type: 'text',
          x: 48,
          y: 48,
          w: 516,
          h: 696,
          text: chunk,
          fontSize: 11,
          fontFamily: '"Calibri", Arial, sans-serif',
          color: '#111827',
          bold: false,
          italic: false,
          align: 'left',
          fillEnabled: false,
          fillColor: '#ffffff',
          opacity: 1
        }]
      });
    }
    return pages;
  }

  function formatBatesNumber(index, opts) {
    const o = opts || {};
    const prefix = String(o.prefix || '');
    const suffix = String(o.suffix || '');
    const start = Math.max(0, parseInt(o.startNumber, 10) || 1);
    const digits = Math.max(1, Math.min(12, parseInt(o.digits, 10) || 6));
    const numStr = String(start + index).padStart(digits, '0');
    return prefix + numStr + suffix;
  }

  function buildBatesElement(pageSize, sequenceIndex, opts, id) {
    const o = opts || {};
    const text = formatBatesNumber(sequenceIndex, o);
    const pos = o.position || 'bottom-right';
    const fontSize = Number(o.fontSize) || 10;
    const marginX = 32;
    const marginY = 20;
    const boxW = Math.max(140, pageSize.w - marginX * 2);
    const boxH = Math.max(18, fontSize * 1.6);
    const isTop = pos.startsWith('top');
    let align = 'right';
    if (pos.endsWith('left')) align = 'left';
    else if (pos.endsWith('center')) align = 'center';

    return {
      id: id || ('bates_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      type: 'text',
      isBates: true,
      x: marginX,
      y: isTop ? marginY : pageSize.h - marginY - boxH,
      w: boxW,
      h: boxH,
      text: text,
      fontSize: fontSize,
      fontFamily: '"Courier New", Consolas, monospace',
      color: o.color || '#111827',
      bold: true,
      italic: false,
      align: align,
      fillEnabled: false,
      fillColor: '#ffffff',
      opacity: 1
    };
  }

  return {
    parsePageRange: parsePageRange,
    findTextMatches: findTextMatches,
    buildWatermarkElement: buildWatermarkElement,
    buildHeaderFooterElement: buildHeaderFooterElement,
    formatBatesNumber: formatBatesNumber,
    buildBatesElement: buildBatesElement,
    extractAcroFormFields: extractAcroFormFields,
    applyAcroFormValues: applyAcroFormValues,
    normalizeCropMargins: normalizeCropMargins,
    hasActiveCrop: hasActiveCrop,
    computeSmartGuides: computeSmartGuides,
    collectPageTextLines: collectPageTextLines,
    exportPagesToPlainText: exportPagesToPlainText,
    exportPagesToHtml: exportPagesToHtml,
    exportPagesToWordDoc: exportPagesToWordDoc,
    buildTextPagesFromString: buildTextPagesFromString,
    COMPRESSION_PRESETS: COMPRESSION_PRESETS
  };
});
