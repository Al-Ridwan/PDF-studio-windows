(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFStudioFonts = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const POSTSCRIPT_ALIASES = {
    'timesnewromanpsmt': 'Times New Roman',
    'timesnewromanps': 'Times New Roman',
    'timesnewroman': 'Times New Roman',
    'times-roman': 'Times New Roman',
    'times': 'Times New Roman',
    'arialmt': 'Arial',
    'arial': 'Arial',
    'arialnarrow': 'Arial Narrow',
    'arialblack': 'Arial Black',
    'helvetica': 'Helvetica',
    'helveticaneue': 'Helvetica Neue',
    'couriernewpsmt': 'Courier New',
    'couriernewps': 'Courier New',
    'couriernew': 'Courier New',
    'courier': 'Courier New',
    'calibri': 'Calibri',
    'cambria': 'Cambria',
    'candara': 'Candara',
    'consolas': 'Consolas',
    'constantia': 'Constantia',
    'corbel': 'Corbel',
    'georgia': 'Georgia',
    'verdana': 'Verdana',
    'tahoma': 'Tahoma',
    'trebuchetms': 'Trebuchet MS',
    'segoeui': 'Segoe UI',
    'comicsansms': 'Comic Sans MS',
    'impact': 'Impact',
    'palatinolinotype': 'Palatino Linotype',
    'palatino': 'Palatino',
    'garamond': 'Garamond',
    'centurygothic': 'Century Gothic',
    'bookantiqua': 'Book Antiqua',
    'bookmanoldstyle': 'Bookman Old Style',
    'franklingothicmedium': 'Franklin Gothic Medium',
    'franklingothic': 'Franklin Gothic',
    'lucidasansunicode': 'Lucida Sans Unicode',
    'lucidaconsole': 'Lucida Console',
    'lucidasans': 'Lucida Sans',
    'baskerville': 'Baskerville',
    'didot': 'Didot',
    'optima': 'Optima',
    'futura': 'Futura',
    'gill sans': 'Gill Sans',
    'gillsans': 'Gill Sans',
    'rockwell': 'Rockwell',
    'opensans': 'Open Sans',
    'sourcesanspro': 'Source Sans Pro',
    'sourcesans3': 'Source Sans 3',
    'sourcecodepro': 'Source Code Pro',
    'notosans': 'Noto Sans',
    'notoserif': 'Noto Serif',
    'ptsans': 'PT Sans',
    'ptserif': 'PT Serif',
    'ibmplexsans': 'IBM Plex Sans',
    'ibmplexserif': 'IBM Plex Serif',
    'ibmplexmono': 'IBM Plex Mono',
    'jetbrainsmono': 'JetBrains Mono',
    'firacode': 'Fira Code',
    'firasans': 'Fira Sans',
    'worksans': 'Work Sans',
    'dm sans': 'DM Sans',
    'dmsans': 'DM Sans',
    'playfairdisplay': 'Playfair Display',
    'merriweather': 'Merriweather',
    'montserrat': 'Montserrat',
    'poppins': 'Poppins',
    'roboto': 'Roboto',
    'robotomono': 'Roboto Mono',
    'robotoslab': 'Roboto Slab',
    'lato': 'Lato',
    'inter': 'Inter',
    'nunito': 'Nunito',
    'raleway': 'Raleway',
    'ubuntu': 'Ubuntu',
    'oswald': 'Oswald',
    'aptos': 'Aptos'
  };

  const CURATED_FONT_LIBRARY = {
    'Sans-Serif': [
      'Arial', 'Arial Narrow', 'Arial Black', 'Aptos', 'Calibri', 'Candara',
      'Century Gothic', 'Corbel', 'Franklin Gothic Medium', 'Gill Sans',
      'Helvetica', 'Helvetica Neue', 'Impact', 'Inter', 'Lato', 'Lucida Sans Unicode',
      'Montserrat', 'Noto Sans', 'Open Sans', 'Poppins', 'Roboto', 'Segoe UI',
      'Tahoma', 'Trebuchet MS', 'Verdana'
    ],
    'Serif': [
      'Baskerville', 'Book Antiqua', 'Bookman Old Style', 'Cambria', 'Constantia',
      'Didot', 'Garamond', 'Georgia', 'Merriweather', 'Noto Serif',
      'Palatino Linotype', 'Playfair Display', 'Rockwell', 'Times New Roman'
    ],
    'Monospace': [
      'Consolas', 'Courier New', 'Fira Code', 'IBM Plex Mono', 'JetBrains Mono',
      'Lucida Console', 'Menlo', 'Monaco', 'Roboto Mono', 'Source Code Pro'
    ],
    'Display & Script': [
      'Brush Script MT', 'Comic Sans MS', 'Copperplate', 'Futura', 'Gabriola',
      'Ink Free', 'Lucida Handwriting', 'Mistral', 'Optima', 'Papyrus', 'Segoe Script'
    ]
  };

  function inferGenericFallback(familyName, styleFontFamily) {
    const combined = (String(familyName || '') + ' ' + String(styleFontFamily || '')).toLowerCase();
    if (/courier|mono|consolas|menlo|code|typewriter/.test(combined)) {
      return 'monospace';
    }
    if (
      (/times|georgia|garamond|cambria|palatino|baskerville|didot|constantia|book|rockwell|merriweather|playfair/.test(combined)) ||
      (combined.includes('serif') && !combined.includes('sans-serif') && !combined.includes('sans'))
    ) {
      return 'serif';
    }
    if (/script|handwriting|brush|cursive|comic|ink free|mistral|gabriola/.test(combined)) {
      return 'cursive';
    }
    return 'sans-serif';
  }

  function parsePdfFontName(rawName, styleFontFamily, loadedName) {
    let cleaned = String(rawName || '').trim();
    // Strip 6-letter PDF subset tag like "BCDEEE+Calibri-Bold"
    cleaned = cleaned.replace(/^[A-Z]{6}\+/, '');
    // Strip leading slash if present
    cleaned = cleaned.replace(/^\//, '');

    const bold = /(?:^|[-_, ])(bold|black|heavy|demi|semibold|extrabold|ultrabold|bd|b)(?:$|[-_, ]|it|italic|oblique|mt)/i.test(cleaned) ||
      /Bold|Black|Heavy|Semibold|Demi/i.test(cleaned);
    const italic = /(?:^|[-_, ])(italic|oblique|slant|ital|it|ob)(?:$|[-_, ]|mt)/i.test(cleaned) ||
      /Italic|Oblique/i.test(cleaned);

    // Strip common PostScript foundry/encoding suffixes first, then weight/style suffixes
    let base = cleaned
      .replace(/(PSMT|MT|Std|Pro)$/i, '')
      .replace(/[-_,](BoldItalic|BoldOblique|SemiBoldItalic|SemiboldItalic|Bold|Italic|Oblique|Regular|Roman|Medium|Light|Thin|Semibold|SemiBold|ExtraBold|Black|Heavy|Condensed|Narrow|Book|Demi)$/i, '')
      .replace(/[-_,](Bold|Italic|Oblique|Regular|Roman|Medium|Light|PS)$/i, '')
      .replace(/PS$/i, '')
      .replace(/[_]+/g, ' ')
      .trim();

    const lookupKey = base.toLowerCase().replace(/[\s_-]+/g, '');
    let familyName = POSTSCRIPT_ALIASES[lookupKey] || POSTSCRIPT_ALIASES[base.toLowerCase()];

    if (!familyName) {
      if (base && !/^g[_\s]d\d+[_\s]f\d+$/i.test(base) && !/^f\d+$/i.test(base)) {
        // Insert spaces in CamelCase names like "SegoeUI" -> "Segoe UI"
        familyName = base
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
          .replace(/\s+/g, ' ')
          .trim();
      } else {
        const fb = inferGenericFallback('', styleFontFamily);
        if (fb === 'serif') familyName = 'Times New Roman';
        else if (fb === 'monospace') familyName = 'Courier New';
        else familyName = 'Arial';
      }
    }

    const genericFallback = inferGenericFallback(familyName, styleFontFamily);
    const cssParts = [];
    // Put PDF.js loaded embedded font first if present so original glyphs match 1:1,
    // followed by the exact resolved family name for newly typed characters!
    if (loadedName && /^[\w-]+$/.test(String(loadedName))) {
      cssParts.push('"' + loadedName + '"');
    }
    cssParts.push('"' + familyName.replace(/"/g, '') + '"');
    cssParts.push(genericFallback);

    return {
      familyName: familyName,
      cssFontFamily: cssParts.join(', '),
      bold: !!bold,
      italic: !!italic,
      genericFallback: genericFallback
    };
  }

  // Minimal TrueType/OpenType 'name' table parser (Node.js only) to extract exact installed font family names
  function parseTtfFontFamily(buf) {
    try {
      if (!buf || buf.length < 12) return null;
      const sfnt = buf.readUInt32BE(0);
      // TrueType (0x00010000), OpenType CFF ('OTTO' = 0x4F54544F), Apple ('true' = 0x74727565)
      if (sfnt !== 0x00010000 && sfnt !== 0x4F54544F && sfnt !== 0x74727565) return null;
      const numTables = buf.readUInt16BE(4);
      let nameOffset = 0;
      for (let i = 0; i < numTables; i++) {
        const off = 12 + i * 16;
        if (off + 16 > buf.length) break;
        const tag = buf.toString('ascii', off, off + 4);
        if (tag === 'name') {
          nameOffset = buf.readUInt32BE(off + 8);
          break;
        }
      }
      if (!nameOffset || nameOffset + 6 > buf.length) return null;
      const count = buf.readUInt16BE(nameOffset + 2);
      const stringOffset = nameOffset + buf.readUInt16BE(nameOffset + 4);

      let preferred = null; // nameID 16 (Typographic Family)
      let basic = null;     // nameID 1 (Font Family)

      for (let i = 0; i < count; i++) {
        const rec = nameOffset + 6 + i * 12;
        if (rec + 12 > buf.length) break;
        const platformID = buf.readUInt16BE(rec);
        const nameID = buf.readUInt16BE(rec + 6);
        if (nameID !== 1 && nameID !== 16) continue;
        const len = buf.readUInt16BE(rec + 8);
        const strOff = stringOffset + buf.readUInt16BE(rec + 10);
        if (strOff + len > buf.length || len === 0) continue;

        let str = '';
        if (platformID === 3 || platformID === 0) {
          // UTF-16BE
          const chars = [];
          for (let j = 0; j + 1 < len; j += 2) {
            chars.push(buf.readUInt16BE(strOff + j));
          }
          str = String.fromCharCode.apply(null, chars).trim();
        } else if (platformID === 1) {
          str = buf.toString('latin1', strOff, strOff + len).trim();
        }
        if (!str || str.startsWith('.')) continue;

        if (nameID === 16 && (!preferred || platformID === 3)) preferred = str;
        if (nameID === 1 && (!basic || platformID === 3)) basic = str;
      }
      return preferred || basic || null;
    } catch (_e) {
      return null;
    }
  }

  function scanSystemFontsNode(fs, path) {
    const dirs = [];
    if (process.platform === 'win32') {
      const winDir = process.env.WINDIR || 'C:\\Windows';
      dirs.push(path.join(winDir, 'Fonts'));
      if (process.env.LOCALAPPDATA) {
        dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
      }
    } else if (process.platform === 'darwin') {
      dirs.push('/System/Library/Fonts', '/Library/Fonts');
    } else {
      dirs.push('/usr/share/fonts', '/usr/local/share/fonts');
    }

    const families = new Set();
    for (let d = 0; d < dirs.length; d++) {
      const dir = dirs[d];
      let entries;
      try {
        entries = fs.readdirSync(dir);
      } catch (_e) {
        continue;
      }
      for (let i = 0; i < entries.length; i++) {
        const file = entries[i];
        if (!/\.(ttf|otf)$/i.test(file)) continue;
        try {
          const full = path.join(dir, file);
          // Read only the first 64KB — the 'name' table is almost always near the top, fall back if needed
          const fd = fs.openSync(full, 'r');
          try {
            const stat = fs.fstatSync(fd);
            const readSize = Math.min(stat.size, 65536);
            let buf = Buffer.allocUnsafe(readSize);
            fs.readSync(fd, buf, 0, readSize, 0);
            let fam = parseTtfFontFamily(buf);
            if (!fam && stat.size > readSize && stat.size <= 4 * 1024 * 1024) {
              buf = Buffer.allocUnsafe(stat.size);
              fs.readSync(fd, buf, 0, stat.size, 0);
              fam = parseTtfFontFamily(buf);
            }
            if (fam && fam.length <= 60) {
              families.add(fam);
            }
          } finally {
            fs.closeSync(fd);
          }
        } catch (_e) {
          // Skip unreadable font files
        }
      }
    }
    return Array.from(families).sort(function (a, b) {
      return a.localeCompare(b, undefined, { sensitivity: 'base' });
    });
  }

  return {
    CURATED_FONT_LIBRARY: CURATED_FONT_LIBRARY,
    inferGenericFallback: inferGenericFallback,
    parsePdfFontName: parsePdfFontName,
    parseTtfFontFamily: parseTtfFontFamily,
    scanSystemFontsNode: scanSystemFontsNode
  };
});
