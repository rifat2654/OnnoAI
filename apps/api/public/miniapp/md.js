/* Onno AI — safe Markdown renderer + tiny syntax highlighter.
 *
 * Security model: the input is ALWAYS HTML-escaped first; every
 * transform below operates on escaped text and only emits tags this
 * file creates. Links/images are restricted to http(s) URLs. Code
 * block contents are escaped, highlighted with span wrappers, and
 * the RAW code is kept in a JS registry (window.__onnoCodeBlocks)
 * so Copy/Download buttons never round-trip code through HTML
 * attributes.
 */
(function () {
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escAttr(s) { return esc(s).replace(/"/g, '&quot;'); }

  var KEYWORDS = /\b(const|let|var|function|return|if|else|elif|for|while|do|switch|case|break|continue|new|class|extends|import|from|export|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|def|print|lambda|None|True|False|none|true|false|null|undefined|this|self|void|int|float|string|bool|public|private|static|package|func|go|defer|SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN|CREATE|TABLE)\b/g;

  /* Highlight ALREADY-escaped code. Order: comments, strings,
   * numbers, keywords — done with placeholder tokens so spans never
   * nest inside each other. */
  function highlight(escapedCode) {
    var tokens = [];
    function stash(html) { tokens.push(html); return '\u0001' + (tokens.length - 1) + '\u0002'; }
    var s = escapedCode;
    s = s.replace(/(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)/g, function (m) { return stash('<span class="tk-c">' + m + '</span>'); });
    s = s.replace(/(&quot;|"|')(?:\\.|(?!\1)[^\\\n])*?\1|`(?:\\.|[^`\\])*?`/g, function (m) { return stash('<span class="tk-s">' + m + '</span>'); });
    s = s.replace(/\b(\d+(?:\.\d+)?)\b/g, function (m) { return stash('<span class="tk-n">' + m + '</span>'); });
    s = s.replace(KEYWORDS, function (m) { return stash('<span class="tk-k">' + m + '</span>'); });
    s = s.replace(/\u0001(\d+)\u0002/g, function (_, i) { return tokens[Number(i)]; });
    return s;
  }

  function inline(escaped) {
    var s = escaped;
    s = s.replace(/`([^`\n]+)`/g, '<code class="md-ic">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img class="md-img" src="$2" alt="$1" loading="lazy">');
    s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  }

  function renderBlocks(escapedText, codeBlocks) {
    var lines = escapedText.split('\n');
    var out = [];
    var i = 0;
    function isTableSep(l) { return /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && l.indexOf('-') >= 0; }
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }
      var h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) { out.push('<h' + (h[1].length + 2) + ' class="md-h">' + inline(h[2]) + '</h' + (h[1].length + 2) + '>'); i++; continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr class="md-hr">'); i++; continue; }
      if (/^\s*&gt;\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) { quote.push(lines[i].replace(/^\s*&gt;\s?/, '')); i++; }
        out.push('<blockquote class="md-q">' + inline(quote.join('<br>')) + '</blockquote>');
        continue;
      }
      if (line.indexOf('|') >= 0 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        var head = line.split('|').map(function (c) { return c.trim(); }).filter(function (c, ix, a) { return !(ix === 0 && c === '') && !(ix === a.length - 1 && c === ''); });
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].indexOf('|') >= 0 && lines[i].trim()) {
          rows.push(lines[i].split('|').map(function (c) { return c.trim(); }).filter(function (c, ix, a) { return !(ix === 0 && c === '') && !(ix === a.length - 1 && c === ''); }));
          i++;
        }
        out.push('<div class="md-tw"><table class="md-t"><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
        continue;
      }
      if (/^\s*[-*•]\s+/.test(line)) {
        var ul = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) { ul.push(lines[i].replace(/^\s*[-*•]\s+/, '')); i++; }
        out.push('<ul class="md-ul">' + ul.map(function (x) { return '<li>' + inline(x) + '</li>'; }).join('') + '</ul>');
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        var ol = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { ol.push(lines[i].replace(/^\s*\d+[.)]\s+/, '')); i++; }
        out.push('<ol class="md-ol">' + ol.map(function (x) { return '<li>' + inline(x) + '</li>'; }).join('') + '</ol>');
        continue;
      }
      var para = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s/.test(lines[i]) && !/^\s*[-*•]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i]) && !/^\s*&gt;\s?/.test(lines[i])) { para.push(lines[i]); i++; }
      out.push('<p class="md-p">' + inline(para.join('<br>')) + '</p>');
    }
    return out.join('');
  }

  function renderMarkdown(md) {
    var text = String(md == null ? '' : md);
    // Global registry so indices stay unique across re-renders.
    var registry = (window.__onnoCodeBlocks = window.__onnoCodeBlocks || []);
    var parts = [];
    var re = /```([a-zA-Z0-9+#-]*)\n?([\s\S]*?)(?:```|$)/g;
    var last = 0; var m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parts.push({ t: 'text', v: text.slice(last, m.index) });
      parts.push({ t: 'code', lang: (m[1] || 'code').slice(0, 20), code: m[2].replace(/\n$/, '') });
      last = re.lastIndex;
    }
    if (last < text.length) parts.push({ t: 'text', v: text.slice(last) });
    var html = parts.map(function (p) {
      if (p.t === 'text') return renderBlocks(esc(p.v));
      var idx = registry.length;
      registry.push(p.code);
      return '<div class="md-code"><div class="md-code-head"><span>' + escAttr(p.lang) + '</span><span class="md-code-btns">' +
        '<button type="button" data-code-copy="' + idx + '">Copy</button>' +
        '<button type="button" data-code-dl="' + idx + '">Download</button></span></div>' +
        '<pre><code>' + highlight(esc(p.code)) + '</code></pre></div>';
    }).join('');
    return { html: html, codeBlocks: registry };
  }

  window.ONNO_MD = { render: renderMarkdown, esc: esc, highlight: highlight };
})();
