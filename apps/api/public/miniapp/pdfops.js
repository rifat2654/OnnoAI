/* Onno AI — PDF + archive operations (Universal Workspace, Stage 6).
 *
 * Pure functions: every PDF op takes the pdf-lib library object as
 * its first argument and works on ArrayBuffers/Uint8Arrays, so the
 * exact code that runs in the browser is exercised in Node tests
 * against the real pdf-lib package. ZIP helpers are dependency-free
 * and likewise validated against real zip archives in tests.
 */
(function () {
  /* ---------------- ZIP (STORE method writer + entry parser) -------- */
  var CRC_TABLE = null;
  function crc32(data) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function zipStore(files) {
    // files: [{name, data:Uint8Array}] → Uint8Array zip (STORE, UTF-8 names)
    var enc = new TextEncoder();
    var chunks = [];
    var central = [];
    var offset = 0;
    function u16(v) { return [v & 0xff, (v >>> 8) & 0xff]; }
    function u32(v) { return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]; }
    function push(arr) { var b = new Uint8Array(arr); chunks.push(b); offset += b.length; }
    for (var fi = 0; fi < files.length; fi++) {
      var f = files[fi];
      var nameBytes = enc.encode(f.name);
      var crc = crc32(f.data);
      var localOffset = offset;
      push([].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(f.data.length), u32(f.data.length), u16(nameBytes.length), u16(0)));
      push(nameBytes);
      chunks.push(f.data); offset += f.data.length;
      central.push({ nameBytes: nameBytes, crc: crc, size: f.data.length, offset: localOffset });
    }
    var cdStart = offset;
    for (var ci = 0; ci < central.length; ci++) {
      var c = central[ci];
      push([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(c.crc), u32(c.size), u32(c.size), u16(c.nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset)));
      push(c.nameBytes);
    }
    push([].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(offset - cdStart), u32(cdStart), u16(0)));
    var total = 0;
    for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var j = 0; j < chunks.length; j++) { out.set(chunks[j], pos); pos += chunks[j].length; }
    return out;
  }
  function readZipEntries(data) {
    // Parses local file headers; returns [{name, method, compSize, dataStart}]
    var view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    var dec = new TextDecoder();
    var entries = [];
    var off = 0;
    while (off + 30 <= data.length) {
      var sig = view.getUint32(off, true);
      if (sig !== 0x04034b50) break;
      var method = view.getUint16(off + 8, true);
      var compSize = view.getUint32(off + 18, true);
      var nameLen = view.getUint16(off + 26, true);
      var extraLen = view.getUint16(off + 28, true);
      var name = dec.decode(data.subarray(off + 30, off + 30 + nameLen));
      var dataStart = off + 30 + nameLen + extraLen;
      entries.push({ name: name, method: method, compSize: compSize, dataStart: dataStart });
      if (compSize === 0 && (view.getUint16(off + 6, true) & 0x08)) break; // data-descriptor entries: stop (unsupported layout)
      off = dataStart + compSize;
    }
    return entries;
  }

  /* ---------------- PDF ops (pdf-lib injected) ---------------------- */
  function parsePages(spec, total) {
    // "1-3,5" → sorted unique 0-based indexes within range; empty → all
    var out = new Set();
    if (!spec || !String(spec).trim()) { for (var i = 0; i < total; i++) out.add(i); return Array.from(out); }
    String(spec).split(',').forEach(function (part) {
      var m = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) { for (var p = Number(m[1]); p <= Number(m[2]); p++) if (p >= 1 && p <= total) out.add(p - 1); }
      else { var n = Number(part.trim()); if (n >= 1 && n <= total) out.add(n - 1); }
    });
    return Array.from(out).sort(function (a, b) { return a - b; });
  }
  async function pdfMerge(L, buffers) {
    var out = await L.PDFDocument.create();
    for (var i = 0; i < buffers.length; i++) {
      var src = await L.PDFDocument.load(buffers[i]);
      var pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach(function (p) { out.addPage(p); });
    }
    return out.save();
  }
  async function pdfRotate(L, buffer, degrees) {
    var doc = await L.PDFDocument.load(buffer);
    var current = L.degrees ? null : null;
    doc.getPages().forEach(function (page) {
      var cur = page.getRotation().angle || 0;
      page.setRotation(L.degrees((cur + degrees) % 360));
    });
    return doc.save();
  }
  async function pdfExtract(L, buffer, spec) {
    var src = await L.PDFDocument.load(buffer);
    var idx = parsePages(spec, src.getPageCount());
    var out = await L.PDFDocument.create();
    var pages = await out.copyPages(src, idx);
    pages.forEach(function (p) { out.addPage(p); });
    return out.save();
  }
  async function pdfSplitParts(L, buffer) {
    // → [{name, data}] one single-page PDF per page
    var src = await L.PDFDocument.load(buffer);
    var parts = [];
    for (var i = 0; i < src.getPageCount(); i++) {
      var one = await L.PDFDocument.create();
      var copied = await one.copyPages(src, [i]);
      one.addPage(copied[0]);
      parts.push({ name: 'page-' + (i + 1) + '.pdf', data: await one.save() });
    }
    return parts;
  }
  async function pdfPageNumbers(L, buffer) {
    var doc = await L.PDFDocument.load(buffer);
    var font = await doc.embedFont(L.StandardFonts.Helvetica);
    var total = doc.getPageCount();
    doc.getPages().forEach(function (page, i) {
      var size = page.getSize();
      var label = (i + 1) + ' / ' + total;
      var w = font.widthOfTextAtSize(label, 10);
      page.drawText(label, { x: (size.width - w) / 2, y: 18, size: 10, font: font, color: L.rgb(0.35, 0.35, 0.35) });
    });
    return doc.save();
  }
  async function imagesToPdf(L, images) {
    // images: [{data:Uint8Array, type:'image/jpeg'|'image/png'}]
    var doc = await L.PDFDocument.create();
    for (var i = 0; i < images.length; i++) {
      var embedded = images[i].type === 'image/png' ? await doc.embedPng(images[i].data) : await doc.embedJpg(images[i].data);
      var page = doc.addPage([embedded.width, embedded.height]);
      page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
    }
    return doc.save();
  }
  async function pdfPageCount(L, buffer) {
    var doc = await L.PDFDocument.load(buffer);
    return doc.getPageCount();
  }

  window.ONNO_PDF = {
    crc32: crc32, zipStore: zipStore, readZipEntries: readZipEntries, parsePages: parsePages,
    pdfMerge: pdfMerge, pdfRotate: pdfRotate, pdfExtract: pdfExtract, pdfSplitParts: pdfSplitParts,
    pdfPageNumbers: pdfPageNumbers, imagesToPdf: imagesToPdf, pdfPageCount: pdfPageCount,
  };
})();
