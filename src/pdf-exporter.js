(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFStudioExporter = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function getEffectivePageSize(page) {
    const rot = (((page && page.rotation) || 0) % 360 + 360) % 360;
    if (rot === 90 || rot === 270) {
      return { w: page.height, h: page.width };
    }
    return { w: page.width, h: page.height };
  }

  function hexToRgb(hex, fallbackHex) {
    let raw = String(hex || fallbackHex || '#111827').trim();
    if (raw.startsWith('#')) raw = raw.slice(1);
    if (raw.length === 3) {
      raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(raw)) {
      raw = '111827';
    }
    const num = parseInt(raw, 16);
    return {
      r: ((num >> 16) & 255) / 255,
      g: ((num >> 8) & 255) / 255,
      b: (num & 255) / 255
    };
  }

  function resolveStandardFont(fontFamily, bold, italic, StandardFonts) {
    const fam = String(fontFamily || '').toLowerCase();
    const isMono = /courier|mono|consolas|menlo|fira code|jetbrains|source code|lucida console/.test(fam);
    const isSerif = !isMono && (
      /times|georgia|garamond|cambria|palatino|baskerville|didot|constantia|book antiqua|bookman|rockwell|merriweather|playfair/.test(fam) ||
      (fam.includes('serif') && !fam.includes('sans-serif'))
    );

    if (isMono) {
      if (bold && italic) return StandardFonts.CourierBoldOblique;
      if (bold) return StandardFonts.CourierBold;
      if (italic) return StandardFonts.CourierOblique;
      return StandardFonts.Courier;
    }
    if (isSerif) {
      if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
      if (bold) return StandardFonts.TimesRomanBold;
      if (italic) return StandardFonts.TimesRomanItalic;
      return StandardFonts.TimesRoman;
    }
    if (bold && italic) return StandardFonts.HelveticaBoldOblique;
    if (bold) return StandardFonts.HelveticaBold;
    if (italic) return StandardFonts.HelveticaOblique;
    return StandardFonts.Helvetica;
  }

  function canEncodeWithFont(font, text) {
    try {
      const normalized = String(text || '').replace(/\r\n/g, '\n');
      const paragraphs = normalized.split('\n');
      for (let i = 0; i < paragraphs.length; i++) {
        if (paragraphs[i].length > 0) {
          font.encodeText(paragraphs[i]);
        }
      }
      return true;
    } catch (_e) {
      return false;
    }
  }

  function wrapVectorText(font, text, fontSize, maxWidth) {
    const paragraphs = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    for (let p = 0; p < paragraphs.length; p++) {
      const words = paragraphs[p].split(' ');
      let line = '';
      for (let w = 0; w < words.length; w++) {
        const test = line ? line + ' ' + words[w] : words[w];
        if (line && font.widthOfTextAtSize(test, fontSize) > maxWidth) {
          out.push(line);
          line = words[w];
        } else {
          line = test;
        }
      }
      out.push(line);
    }
    return out;
  }

  function hasRedactions(page) {
    return getLastRedactIndex((page && page.elements) || []) >= 0;
  }

  function getLastRedactIndex(elements) {
    if (!Array.isArray(elements)) return -1;
    for (let i = elements.length - 1; i >= 0; i--) {
      if (elements[i] && elements[i].type === 'redact') return i;
    }
    return -1;
  }

  function drawVectorTextElement(pdfPage, el, font, rgb, scaleX, scaleY, pageHeight) {
    const opacity = el.opacity != null ? el.opacity : 1;

    if (el.origMask) {
      const mc = hexToRgb(el.origMask.color, '#ffffff');
      const mx = (el.origMask.x - 2) * scaleX;
      const mw = (el.origMask.w + 4) * scaleX;
      const mh = (el.origMask.h + 3) * scaleY;
      const my = pageHeight - (el.origMask.y - 1.5 + el.origMask.h + 3) * scaleY;
      pdfPage.drawRectangle({
        x: mx,
        y: my,
        width: mw,
        height: mh,
        color: rgb(mc.r, mc.g, mc.b),
        opacity: 1
      });
    }

    if (el.fillEnabled) {
      const fc = hexToRgb(el.fillColor, '#ffffff');
      pdfPage.drawRectangle({
        x: el.x * scaleX,
        y: pageHeight - (el.y + el.h) * scaleY,
        width: el.w * scaleX,
        height: el.h * scaleY,
        color: rgb(fc.r, fc.g, fc.b),
        opacity: opacity
      });
    }

    const fontSize = (el.fontSize || 15) * scaleY;
    const maxWidth = Math.max(40 * scaleX, ((el.w || 100) - 6) * scaleX);
    const lines = wrapVectorText(font, el.text || '', fontSize, maxWidth);
    const lineH = fontSize * 1.32;
    const ascent = font.heightAtSize(fontSize, { descender: false });
    const tc = hexToRgb(el.color, '#111827');
    const textColor = rgb(tc.r, tc.g, tc.b);

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      if (!line) continue;
      let tx = (el.x + 3) * scaleX;
      if (el.align === 'center') {
        const tw = font.widthOfTextAtSize(line, fontSize);
        tx = el.x * scaleX + ((el.w || 0) * scaleX - tw) / 2;
      } else if (el.align === 'right') {
        const tw = font.widthOfTextAtSize(line, fontSize);
        tx = (el.x + (el.w || 0)) * scaleX - tw - 3 * scaleX;
      }
      const topY = pageHeight - ((el.y + 3) * scaleY + li * lineH);
      const baselineY = topY - ascent;
      pdfPage.drawText(line, {
        x: tx,
        y: baselineY,
        size: fontSize,
        font: font,
        color: textColor,
        opacity: opacity
      });
    }
  }

  function drawVectorWatermarkElement(pdfPage, el, font, rgb, degrees, pageWidth, pageHeight) {
    const text = String(el.text || 'CONFIDENTIAL');
    const fontSize = Number(el.fontSize) || 56;
    const opacity = el.opacity != null ? Number(el.opacity) : 0.18;
    const angleDeg = el.rotation != null ? Number(el.rotation) : -35;
    // Canvas clockwise negative angle corresponds to PDF counter-clockwise positive angle
    const pdfAngle = -angleDeg;
    const rad = (pdfAngle * Math.PI) / 180;
    const tw = font.widthOfTextAtSize(text, fontSize);
    const th = font.heightAtSize(fontSize, { descender: false });
    const cx = pageWidth / 2;
    const cy = pageHeight / 2;
    const dx = -tw / 2;
    const dy = -th / 2;
    const x = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
    const y = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
    const tc = hexToRgb(el.color, '#dc2626');
    pdfPage.drawText(text, {
      x: x,
      y: y,
      size: fontSize,
      font: font,
      color: rgb(tc.r, tc.g, tc.b),
      opacity: opacity,
      rotate: degrees(pdfAngle)
    });
  }

  async function partitionElementsForVectorExport(elements, outDoc, fontCache, StandardFonts) {
    const vectorTextEls = [];
    const rasterEls = [];

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el && (el.type === 'text' || el.type === 'watermark')) {
        const fontName = resolveStandardFont(el.fontFamily, el.bold, el.italic, StandardFonts);
        let font = fontCache.get(fontName);
        if (!font) {
          font = await outDoc.embedFont(fontName);
          fontCache.set(fontName, font);
        }
        if (canEncodeWithFont(font, el.text || '')) {
          vectorTextEls.push({ el: el, font: font });
          continue;
        }
      }
      rasterEls.push(el);
    }

    return { vectorTextEls: vectorTextEls, rasterEls: rasterEls };
  }

  async function embedLayerImage(outDoc, pdfPage, layerData, width, height) {
    if (!layerData || !layerData.bytes) return;
    const img = layerData.format === 'jpeg'
      ? await outDoc.embedJpg(layerData.bytes)
      : await outDoc.embedPng(layerData.bytes);
    pdfPage.drawImage(img, { x: 0, y: 0, width: width, height: height });
  }

  async function exportDocumentToPdfBytes(options) {
    const allPages = (options && options.pages) || [];
    const pageIndices = options && Array.isArray(options.pageIndices) ? options.pageIndices : null;
    const pages = pageIndices
      ? pageIndices.filter(function (idx) { return idx >= 0 && idx < allPages.length; }).map(function (idx) { return allPages[idx]; })
      : allPages;
    const sourcePdfStore = (options && options.sourcePdfStore) || new Map();
    const PDFLib = options && options.PDFLib;
    const renderLayerToBytes = options && options.renderLayerToBytes;
    const trueRedaction = options && options.trueRedaction !== undefined ? !!options.trueRedaction : true;
    const metadata = options && options.metadata;
    const formValuesBySource = options && options.formValuesBySource;
    const applyFormValues = options && options.applyFormValues;
    const compression = options && options.compression;
    const encryption = options && options.encryption;
    const securityModule = options && options.securityModule;
    const onProgress = options && options.onProgress;

    if (!PDFLib || !PDFLib.PDFDocument) {
      throw new Error('PDFLib is required for exportDocumentToPdfBytes');
    }

    const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
    const outDoc = await PDFDocument.create();
    const loadedSources = new Map();
    const fontCache = new Map();
    const stats = {
      pageCount: pages.length,
      vectorTextCount: 0,
      redactedPages: 0,
      croppedPages: 0,
      compressed: !!(compression && compression.enabled),
      encrypted: false
    };

    function applyPageCropBox(pdfPage, pg, pageW, pageH) {
      const c = pg && pg.crop;
      if (!c || !(c.top > 0 || c.right > 0 || c.bottom > 0 || c.left > 0)) return;
      const sx = pageW / (getEffectivePageSize(pg).w || pageW);
      const sy = pageH / (getEffectivePageSize(pg).h || pageH);
      const left = Math.max(0, (Number(c.left) || 0) * sx);
      const right = Math.max(0, (Number(c.right) || 0) * sx);
      const top = Math.max(0, (Number(c.top) || 0) * sy);
      const bottom = Math.max(0, (Number(c.bottom) || 0) * sy);
      const cw = Math.max(72, pageW - left - right);
      const ch = Math.max(72, pageH - top - bottom);
      pdfPage.setCropBox(left, bottom, cw, ch);
      pdfPage.setMediaBox(left, bottom, cw, ch);
      stats.croppedPages++;
    }

    function drawVectorItem(pdfPage, item, scaleX, scaleY, pageWidth, pageHeight) {
      if (item.el.type === 'watermark') {
        drawVectorWatermarkElement(pdfPage, item.el, item.font, rgb, degrees, pageWidth, pageHeight);
      } else {
        drawVectorTextElement(pdfPage, item.el, item.font, rgb, scaleX, scaleY, pageHeight);
      }
      stats.vectorTextCount++;
    }

    for (let i = 0; i < pages.length; i++) {
      if (typeof onProgress === 'function') onProgress(i, pages.length);

      const pg = pages[i];
      const size = getEffectivePageSize(pg);
      const elements = pg.elements || [];
      const lastRedactIdx = trueRedaction ? getLastRedactIndex(elements) : -1;
      const needsTrueRedaction = lastRedactIdx >= 0;
      const netRotation = (((pg.rotation || 0) % 360) + 360) % 360;

      // Case 0: Compressed PDF mode — downsample/re-encode pages compactly
      if (compression && compression.enabled && typeof renderLayerToBytes === 'function') {
        const compLayer = renderLayerToBytes(pg, {
          scale: Number(compression.scale) || 1.35,
          quality: Number(compression.quality) || 0.68,
          includeBackground: true,
          elements: elements,
          format: 'jpeg'
        });
        const pdfPage = outDoc.addPage([size.w, size.h]);
        await embedLayerImage(outDoc, pdfPage, compLayer, size.w, size.h);
        applyPageCropBox(pdfPage, pg, size.w, size.h);
        if (needsTrueRedaction) stats.redactedPages++;
        continue;
      }

      // Case 1: True destructive redaction — flatten base PDF + elements up to the last redaction box
      if (needsTrueRedaction && typeof renderLayerToBytes === 'function') {
        const flattened = renderLayerToBytes(pg, {
          scale: 2,
          includeBackground: true,
          elements: elements.slice(0, lastRedactIdx + 1),
          format: 'jpeg'
        });
        const pdfPage = outDoc.addPage([size.w, size.h]);
        await embedLayerImage(outDoc, pdfPage, flattened, size.w, size.h);
        stats.redactedPages++;

        const afterRedact = elements.slice(lastRedactIdx + 1);
        if (afterRedact.length > 0) {
          const { vectorTextEls, rasterEls } = await partitionElementsForVectorExport(
            afterRedact, outDoc, fontCache, StandardFonts
          );
          if (rasterEls.length > 0) {
            const overlay = renderLayerToBytes(pg, {
              scale: 2,
              includeBackground: false,
              elements: rasterEls,
              format: 'png'
            });
            await embedLayerImage(outDoc, pdfPage, overlay, size.w, size.h);
          }
          for (let vi = 0; vi < vectorTextEls.length; vi++) {
            drawVectorItem(pdfPage, vectorTextEls[vi], 1, 1, size.w, size.h);
          }
        }
        applyPageCropBox(pdfPage, pg, size.w, size.h);
        continue;
      }

      // Case 2: Original PDF page (unrotated or without annotations) — preserve original PDF vectors
      let handledOriginal = false;
      if (pg.sourcePdfId && sourcePdfStore.has(pg.sourcePdfId) && pg.sourcePageIndex != null) {
        if (netRotation === 0 || elements.length === 0) {
          try {
            let srcDoc = loadedSources.get(pg.sourcePdfId);
            if (!srcDoc) {
              srcDoc = await PDFDocument.load(sourcePdfStore.get(pg.sourcePdfId), { ignoreEncryption: true });
              if (formValuesBySource && formValuesBySource.has(pg.sourcePdfId) && typeof applyFormValues === 'function') {
                applyFormValues(srcDoc, formValuesBySource.get(pg.sourcePdfId), PDFLib, { flatten: true });
              }
              loadedSources.set(pg.sourcePdfId, srcDoc);
            }
            const copied = await outDoc.copyPages(srcDoc, [pg.sourcePageIndex]);
            const pdfPage = outDoc.addPage(copied[0]);

            if (netRotation !== 0) {
              const existingRot = pdfPage.getRotation().angle || 0;
              pdfPage.setRotation(degrees((existingRot + netRotation) % 360));
            }

            if (elements.length > 0) {
              const pSize = pdfPage.getSize();
              const scaleX = pSize.width / size.w;
              const scaleY = pSize.height / size.h;
              const { vectorTextEls, rasterEls } = await partitionElementsForVectorExport(
                elements, outDoc, fontCache, StandardFonts
              );
              if (rasterEls.length > 0 && typeof renderLayerToBytes === 'function') {
                const overlay = renderLayerToBytes(pg, {
                  scale: 2,
                  includeBackground: false,
                  elements: rasterEls,
                  format: 'png'
                });
                await embedLayerImage(outDoc, pdfPage, overlay, pSize.width, pSize.height);
              }
              for (let vi = 0; vi < vectorTextEls.length; vi++) {
                drawVectorItem(pdfPage, vectorTextEls[vi], scaleX, scaleY, pSize.width, pSize.height);
              }
            }
            const finalSize = pdfPage.getSize();
            applyPageCropBox(pdfPage, pg, finalSize.width, finalSize.height);
            handledOriginal = true;
          } catch (_e) {
            handledOriginal = false;
          }
        }
      }

      if (handledOriginal) continue;

      // Case 3: Blank/template/sample page or rotated annotated PDF — keep vector text sharp
      const pdfPage = outDoc.addPage([size.w, size.h]);
      const { vectorTextEls, rasterEls } = await partitionElementsForVectorExport(
        elements, outDoc, fontCache, StandardFonts
      );
      const hasComplexBg = !!(pg.bgImageDataUrl || pg.bgType === 'lined' || pg.bgType === 'grid');

      if ((hasComplexBg || rasterEls.length > 0) && typeof renderLayerToBytes === 'function') {
        const baseImg = renderLayerToBytes(pg, {
          scale: 2,
          includeBackground: true,
          elements: rasterEls,
          format: 'jpeg'
        });
        await embedLayerImage(outDoc, pdfPage, baseImg, size.w, size.h);
      } else if (pg.bgColor && pg.bgColor.toLowerCase() !== '#ffffff') {
        const bgc = hexToRgb(pg.bgColor, '#ffffff');
        pdfPage.drawRectangle({
          x: 0,
          y: 0,
          width: size.w,
          height: size.h,
          color: rgb(bgc.r, bgc.g, bgc.b)
        });
      }

      for (let vi = 0; vi < vectorTextEls.length; vi++) {
        drawVectorItem(pdfPage, vectorTextEls[vi], 1, 1, size.w, size.h);
      }
      applyPageCropBox(pdfPage, pg, size.w, size.h);
    }

    if (metadata && typeof metadata === 'object') {
      if (metadata.title) outDoc.setTitle(String(metadata.title));
      if (metadata.author) outDoc.setAuthor(String(metadata.author));
      if (metadata.subject) outDoc.setSubject(String(metadata.subject));
      if (metadata.creator) outDoc.setCreator(String(metadata.creator));
      if (metadata.keywords) {
        const kw = Array.isArray(metadata.keywords)
          ? metadata.keywords
          : String(metadata.keywords).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        if (kw.length) outDoc.setKeywords(kw);
      }
    }

    let pdfBytes;
    if (encryption && (encryption.userPassword || encryption.ownerPassword) && securityModule && typeof securityModule.saveEncryptedPdf === 'function') {
      // Materialize all content streams into raw PDF streams before encrypting
      const plainBytes = await outDoc.save({ useObjectStreams: false });
      const encDoc = await PDFDocument.load(plainBytes);
      pdfBytes = await securityModule.saveEncryptedPdf(encDoc, encryption, PDFLib);
      stats.encrypted = true;
    } else {
      pdfBytes = await outDoc.save();
    }
    return { pdfBytes: pdfBytes, stats: stats };
  }

  return {
    getEffectivePageSize: getEffectivePageSize,
    hexToRgb: hexToRgb,
    resolveStandardFont: resolveStandardFont,
    canEncodeWithFont: canEncodeWithFont,
    wrapVectorText: wrapVectorText,
    hasRedactions: hasRedactions,
    getLastRedactIndex: getLastRedactIndex,
    drawVectorTextElement: drawVectorTextElement,
    exportDocumentToPdfBytes: exportDocumentToPdfBytes
  };
});
