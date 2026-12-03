/* Onno Edit Ops — pure helpers for the Background Remover
 * Studio editor: a stored-ZIP writer (batch export), alpha
 * edge-curve math and brush falloff. No DOM: unit-testable
 * in Node, same pattern as onnxops.js. */
(function () {
  /* CRC-32 (IEEE) — table-driven, standard ZIP checksum. */
  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Int32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c;
      }
    }
    var crc = -1;
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ -1) >>> 0;
  }

  /* Minimal genuine ZIP (stored, no compression): local
   * headers + central directory + EOCD. Opens in every
   * unzip tool / OS archive viewer. */
  function zipStore(entries) {
    var enc = new TextEncoder();
    var chunks = [];
    var central = [];
    var offset = 0;
    function u16(v) { return [v & 0xFF, (v >>> 8) & 0xFF]; }
    function u32(v) { return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]; }
    function push(arr) { var b = new Uint8Array(arr); chunks.push(b); offset += b.length; }
    entries.forEach(function (e) {
      var name = enc.encode(e.name);
      var data = e.data instanceof Uint8Array ? e.data : new Uint8Array(e.data);
      var crc = crc32(data);
      var local = [].concat(
        u32(0x04034b50), u16(20), u16(0x0800), u16(0),
        u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length),
        u16(name.length), u16(0)
      );
      var localOffset = offset;
      push(local); chunks.push(name); offset += name.length;
      chunks.push(data); offset += data.length;
      var cen = [].concat(
        u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0),
        u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length),
        u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(localOffset)
      );
      central.push({ head: new Uint8Array(cen), name: name });
    });
    var cdStart = offset;
    central.forEach(function (c) { chunks.push(c.head); chunks.push(c.name); offset += c.head.length + c.name.length; });
    var cdSize = offset - cdStart;
    push([].concat(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdSize), u32(cdStart), u16(0)));
    var total = 0;
    chunks.forEach(function (c) { total += c.length; });
    var out = new Uint8Array(total);
    var pos = 0;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return out;
  }

  /* Edge contrast for the alpha mask: pushes mid-tones
   * toward 0/255 around the 128 pivot. amount 0..100 maps
   * to a 0..0.45 threshold window. amount 0 = identity. */
  function alphaCurve(alpha, amount) {
    var t = (Math.max(0, Math.min(100, amount)) / 100) * 0.45;
    var out = new Uint8ClampedArray(alpha.length);
    if (t <= 0) { out.set(alpha); return out; }
    var lo = 128 * (1 - t) - 0; var hi = 128 * (1 + t);
    var range = hi - lo;
    for (var i = 0; i < alpha.length; i++) {
      var v = (alpha[i] - lo) / range;
      out[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
    }
    return out;
  }

  /* Soft round brush weight at distance d from the center:
   * 1 inside 60% of the radius, easing to 0 at the edge. */
  function brushWeight(d, radius) {
    if (d >= radius) return 0;
    var x = d / radius;
    if (x <= 0.6) return 1;
    var y = (x - 0.6) / 0.4;
    return 1 - y * y;
  }

  window.ONNO_EDIT = { crc32: crc32, zipStore: zipStore, alphaCurve: alphaCurve, brushWeight: brushWeight };
})();
