/* Onno AI — data operations (Universal Workspace, Stage 7).
 * Pure, dependency-free: CSV parsing, column statistics and chart
 * data parsing. The same code runs in the browser and in Node tests.
 */
(function () {
  function parseCsv(text) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var s = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (inQuotes) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
      else field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || (r.length === 1 && r[0].trim() !== ''); });
  }

  function isNum(v) {
    if (v === null || v === undefined) return false;
    var t = String(v).trim().replace(/,/g, '');
    return t !== '' && isFinite(Number(t));
  }

  function columnStats(rows) {
    // rows[0] is treated as the header when it contains non-numeric cells
    if (!rows.length) return { rowCount: 0, columns: [], header: false };
    var first = rows[0];
    var header = first.some(function (c) { return !isNum(c) && String(c).trim() !== ''; });
    var names = header ? first.map(function (c, i) { return String(c).trim() || ('Column ' + (i + 1)); })
                       : first.map(function (_, i) { return 'Column ' + (i + 1); });
    var data = header ? rows.slice(1) : rows;
    var width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    var columns = [];
    for (var ci = 0; ci < width; ci++) {
      var vals = data.map(function (r) { return r[ci]; }).filter(function (v) { return v !== undefined && String(v).trim() !== ''; });
      var nums = vals.filter(isNum).map(function (v) { return Number(String(v).trim().replace(/,/g, '')); });
      var col = { name: names[ci] || ('Column ' + (ci + 1)), count: vals.length, unique: new Set(vals.map(function (v) { return String(v).trim(); })).size };
      if (vals.length && nums.length === vals.length) {
        col.type = 'number';
        col.min = Math.min.apply(null, nums);
        col.max = Math.max.apply(null, nums);
        col.sum = nums.reduce(function (a, b) { return a + b; }, 0);
        col.mean = Math.round((col.sum / nums.length) * 100) / 100;
      } else {
        col.type = 'text';
        var freq = {};
        vals.forEach(function (v) { var k = String(v).trim(); freq[k] = (freq[k] || 0) + 1; });
        col.top = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 3)
          .map(function (k) { return k + ' (' + freq[k] + ')'; });
      }
      columns.push(col);
    }
    return { rowCount: data.length, columns: columns, header: header };
  }

  function statsToText(stats, sampleRows) {
    var lines = ['Rows: ' + stats.rowCount, 'Columns: ' + stats.columns.length];
    stats.columns.forEach(function (c) {
      if (c.type === 'number') lines.push('- ' + c.name + ' (number): min ' + c.min + ', max ' + c.max + ', mean ' + c.mean + ', sum ' + c.sum + ', values ' + c.count);
      else lines.push('- ' + c.name + ' (text): ' + c.count + ' values, ' + c.unique + ' unique' + (c.top && c.top.length ? '; most common: ' + c.top.join(', ') : ''));
    });
    if (sampleRows && sampleRows.length) {
      lines.push('Sample rows:');
      sampleRows.slice(0, 6).forEach(function (r) { lines.push('  ' + r.join(' | ')); });
    }
    return lines.join('\n');
  }

  function parseChartData(text) {
    // one "Label, value" (or "Label: value" / "Label value") per line
    var out = [];
    String(text || '').split('\n').forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var m = t.match(/^(.*?)[,:\t]\s*(-?[\d,]*\.?\d+)\s*%?$/);
      if (!m) m = t.match(/^(.*?)\s+(-?[\d,]*\.?\d+)\s*%?$/);
      if (!m) return;
      var label = m[1].trim();
      var value = Number(m[2].replace(/,/g, ''));
      if (label && isFinite(value)) out.push({ label: label.slice(0, 40), value: value });
    });
    return out.slice(0, 24);
  }

  window.ONNO_DATA = { parseCsv: parseCsv, columnStats: columnStats, statsToText: statsToText, parseChartData: parseChartData };
})();
