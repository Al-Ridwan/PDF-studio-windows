(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFStudioSecurity = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Standard PDF 1.4 Padding String (ISO 32000-1 Table 21 / Algorithm 2)
  const PDF_PADDING = new Uint8Array([
    0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41,
    0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08,
    0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80,
    0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A
  ]);

  // Pure-JS MD5 (RFC 1321) — works identically in browser & Node without external deps
  function md5(inputBytes) {
    const msg = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const origLen = msg.length;
    const bitLen = origLen * 8;
    const padLen = ((56 - ((origLen + 1) % 64)) + 64) % 64;
    const buf = new Uint8Array(origLen + 1 + padLen + 8);
    buf.set(msg, 0);
    buf[origLen] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 8, bitLen >>> 0, true);
    dv.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

    const S = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
    ];
    const K = new Uint32Array(64);
    for (let i = 0; i < 64; i++) {
      K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
    }

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    for (let offset = 0; offset < buf.length; offset += 64) {
      const M = new Uint32Array(16);
      for (let j = 0; j < 16; j++) {
        M[j] = dv.getUint32(offset + j * 4, true);
      }
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | ((~B) & D); g = i; }
        else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | (~D)); g = (7 * i) % 16; }
        const tmp = (A + F + K[i] + M[g]) >>> 0;
        A = D;
        D = C;
        C = B;
        B = (B + (((tmp << S[i]) | (tmp >>> (32 - S[i]))) >>> 0)) >>> 0;
      }
      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }

    const out = new Uint8Array(16);
    const odv = new DataView(out.buffer);
    odv.setUint32(0, a0, true);
    odv.setUint32(4, b0, true);
    odv.setUint32(8, c0, true);
    odv.setUint32(12, d0, true);
    return out;
  }

  function rc4(key, data) {
    const s = new Uint8Array(256);
    for (let i = 0; i < 256; i++) s[i] = i;
    let j = 0;
    for (let i = 0; i < 256; i++) {
      j = (j + s[i] + key[i % key.length]) & 0xff;
      const tmp = s[i]; s[i] = s[j]; s[j] = tmp;
    }
    const out = new Uint8Array(data.length);
    let i = 0;
    j = 0;
    for (let k = 0; k < data.length; k++) {
      i = (i + 1) & 0xff;
      j = (j + s[i]) & 0xff;
      const tmp = s[i]; s[i] = s[j]; s[j] = tmp;
      out[k] = data[k] ^ s[(s[i] + s[j]) & 0xff];
    }
    return out;
  }

  function concatBytes(arrays) {
    let total = 0;
    for (let i = 0; i < arrays.length; i++) total += arrays[i].length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (let i = 0; i < arrays.length; i++) {
      out.set(arrays[i], pos);
      pos += arrays[i].length;
    }
    return out;
  }

  function padPassword(pwd) {
    const str = String(pwd || '');
    const out = new Uint8Array(32);
    const len = Math.min(32, str.length);
    for (let i = 0; i < len; i++) out[i] = str.charCodeAt(i) & 0xff;
    for (let i = len; i < 32; i++) out[i] = PDF_PADDING[i - len];
    return out;
  }

  function bytesToHex(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) {
      s += bytes[i].toString(16).padStart(2, '0');
    }
    return s;
  }

  function computeOwnerKey(ownerPwd, userPwd) {
    const paddedOwner = padPassword(ownerPwd || userPwd);
    let hash = md5(paddedOwner);
    for (let i = 0; i < 50; i++) hash = md5(hash);
    const paddedUser = padPassword(userPwd);
    let enc = rc4(hash, paddedUser);
    for (let i = 1; i <= 19; i++) {
      const iterKey = new Uint8Array(16);
      for (let k = 0; k < 16; k++) iterKey[k] = hash[k] ^ i;
      enc = rc4(iterKey, enc);
    }
    return enc;
  }

  function computeEncryptionKey(userPwd, ownerKey, permissions, fileIdBytes) {
    const pBytes = new Uint8Array(4);
    const dv = new DataView(pBytes.buffer);
    dv.setInt32(0, permissions, true);
    let hash = md5(concatBytes([padPassword(userPwd), ownerKey, pBytes, fileIdBytes]));
    for (let i = 0; i < 50; i++) {
      hash = md5(hash.slice(0, 16));
    }
    return hash.slice(0, 16);
  }

  function computeUserKey(encKey, fileIdBytes) {
    const hash = md5(concatBytes([PDF_PADDING, fileIdBytes]));
    let enc = rc4(encKey, hash);
    for (let i = 1; i <= 19; i++) {
      const iterKey = new Uint8Array(16);
      for (let k = 0; k < 16; k++) iterKey[k] = encKey[k] ^ i;
      enc = rc4(iterKey, enc);
    }
    const out = new Uint8Array(32);
    out.set(enc, 0);
    return out;
  }

  function deriveObjectKey(encKey, objNum, genNum) {
    const extra = new Uint8Array([
      objNum & 0xff,
      (objNum >> 8) & 0xff,
      (objNum >> 16) & 0xff,
      genNum & 0xff,
      (genNum >> 8) & 0xff
    ]);
    return md5(concatBytes([encKey, extra])).slice(0, 16);
  }

  function computePermissionsInt(perms) {
    // PDF 1.4 R=3 permissions bitmask (bits 1-2 = 0, bits 7-8 = 1, bits 13-32 = 1)
    let p = -3904; // base with all high bits set, printing & copying off
    const allowPrint = !perms || perms.printing !== false;
    const allowCopy = !perms || perms.copying !== false;
    const allowModify = !perms || perms.modifying !== false;
    if (allowPrint) p |= (1 << 2) | (1 << 11);
    if (allowModify) p |= (1 << 3) | (1 << 5) | (1 << 8) | (1 << 10);
    if (allowCopy) p |= (1 << 4) | (1 << 9);
    return p | 0;
  }

  function encryptPdfObjectRecursive(obj, objKey, PDFLib) {
    const { PDFString, PDFHexString, PDFDict, PDFArray, PDFRawStream } = PDFLib;
    if (!obj) return obj;

    if (obj instanceof PDFRawStream) {
      obj.contents = rc4(objKey, obj.contents);
      encryptPdfObjectRecursive(obj.dict, objKey, PDFLib);
      return obj;
    }
    if (obj instanceof PDFString) {
      const raw = obj.asBytes();
      const enc = rc4(objKey, raw);
      return PDFHexString.of(bytesToHex(enc));
    }
    if (obj instanceof PDFHexString) {
      const raw = obj.asBytes();
      const enc = rc4(objKey, raw);
      return PDFHexString.of(bytesToHex(enc));
    }
    if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) {
        const item = obj.get(i);
        const replaced = encryptPdfObjectRecursive(item, objKey, PDFLib);
        if (replaced !== item) obj.set(i, replaced);
      }
      return obj;
    }
    if (obj instanceof PDFDict) {
      const entries = obj.entries();
      for (let i = 0; i < entries.length; i++) {
        const key = entries[i][0];
        const val = entries[i][1];
        const replaced = encryptPdfObjectRecursive(val, objKey, PDFLib);
        if (replaced !== val) obj.set(key, replaced);
      }
      return obj;
    }
    return obj;
  }

  /**
   * Encrypts a pdf-lib PDFDocument in-place with Standard PDF 1.4 RC4-128 security
   * and returns the encrypted PDF Uint8Array.
   */
  async function saveEncryptedPdf(pdfDoc, encryptionOpts, PDFLib) {
    const userPwd = String((encryptionOpts && encryptionOpts.userPassword) || '');
    const ownerPwd = String((encryptionOpts && encryptionOpts.ownerPassword) || userPwd || 'pdfstudio-owner');
    const permissions = computePermissionsInt(encryptionOpts && encryptionOpts.permissions);

    // Generate deterministic-length 16-byte File ID
    const seedStr = 'PDFStudio-' + Date.now() + '-' + Math.random();
    const seedBytes = new Uint8Array(seedStr.length);
    for (let i = 0; i < seedStr.length; i++) seedBytes[i] = seedStr.charCodeAt(i) & 0xff;
    const fileIdBytes = md5(seedBytes);
    const fileIdHex = bytesToHex(fileIdBytes);

    const ownerKey = computeOwnerKey(ownerPwd, userPwd);
    const encKey = computeEncryptionKey(userPwd, ownerKey, permissions, fileIdBytes);
    const userKey = computeUserKey(encKey, fileIdBytes);

    // First flush any pending updates so all objects are finalized in context
    const ctx = pdfDoc.context;
    const { PDFName, PDFNumber, PDFHexString, PDFArray } = PDFLib;

    // Encrypt every existing indirect object
    const indirectObjects = ctx.enumerateIndirectObjects();
    for (let i = 0; i < indirectObjects.length; i++) {
      const ref = indirectObjects[i][0];
      const obj = indirectObjects[i][1];
      const objKey = deriveObjectKey(encKey, ref.objectNumber, ref.generationNumber);
      const replaced = encryptPdfObjectRecursive(obj, objKey, PDFLib);
      if (replaced !== obj) {
        ctx.assign(ref, replaced);
      }
    }

    // Add /Encrypt dictionary (must NOT be encrypted itself)
    const encryptDict = ctx.obj({
      Filter: PDFName.of('Standard'),
      V: PDFNumber.of(2),
      R: PDFNumber.of(3),
      Length: PDFNumber.of(128),
      P: PDFNumber.of(permissions),
      O: PDFHexString.of(bytesToHex(ownerKey)),
      U: PDFHexString.of(bytesToHex(userKey))
    });
    const encryptRef = ctx.register(encryptDict);
    ctx.trailerInfo.Encrypt = encryptRef;

    const idArr = PDFArray.withContext(ctx);
    idArr.push(PDFHexString.of(fileIdHex));
    idArr.push(PDFHexString.of(fileIdHex));
    ctx.trailerInfo.ID = idArr;

    return await pdfDoc.save({ useObjectStreams: false });
  }

  function computeShortFingerprint(text) {
    const str = String(text || '');
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
    return bytesToHex(md5(bytes)).toUpperCase().slice(0, 16);
  }

  return {
    md5: md5,
    rc4: rc4,
    saveEncryptedPdf: saveEncryptedPdf,
    computeShortFingerprint: computeShortFingerprint
  };
});
