/* Onno Design Ops — pure layout helpers for the Poster Maker and
 * Thumbnail Designer (template designers, NOT AI generation).
 * No DOM access here: wrapLines/layout math is unit-testable in Node;
 * app.js does the actual canvas drawing with these numbers. */
(function () {
  function wrapLines(text, maxChars) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    var lines = [];
    var cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      while (w.length > maxChars) { // hard-break very long words
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(w.slice(0, maxChars));
        w = w.slice(maxChars);
      }
      var next = cur ? cur + ' ' + w : w;
      if (next.length <= maxChars) cur = next;
      else { if (cur) lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  function posterSize(preset) {
    if (preset === 'portrait') return { w: 1240, h: 1754 };
    if (preset === 'story') return { w: 1080, h: 1920 };
    return { w: 1200, h: 1200 }; // square
  }

  /* Title block anchor (as a fraction of height) per layout choice. */
  function titleAnchor(layout) {
    if (layout === 'top') return 0.16;
    if (layout === 'bottom') return 0.78;
    return 0.5; // center
  }

  var ACCENTS = {
    sky: ['#0EA5E9', '#0369A1'], amber: ['#F59E0B', '#B45309'],
    green: ['#10B981', '#065F46'], rose: ['#F43F5E', '#9F1239'],
    violet: ['#8B5CF6', '#5B21B6'],
  };

  window.ONNO_DESIGN = { wrapLines: wrapLines, posterSize: posterSize, titleAnchor: titleAnchor, ACCENTS: ACCENTS };
})();
