/* Onno TTS Ops — pure helpers for Text-to-Speech + Podcast tools.
 * Script parsing, WAV assembly and the Kokoro voice list. No DOM:
 * unit-testable in Node. Kokoro-82M is Apache 2.0; the Bengali voice
 * runs server-side (see the TTS tool). */
(function () {
  var VOICES = [
    { id: 'af_heart', label: 'English (US) · Female' },
    { id: 'am_michael', label: 'English (US) · Male' },
    { id: 'bf_emma', label: 'English (UK) · Female' },
    { id: 'bm_george', label: 'English (UK) · Male' },
    { id: 'hf_alpha', label: 'Hindi · Female' },
    { id: 'hm_omega', label: 'Hindi · Male' },
    { id: 'ef_dora', label: 'Spanish · Female' },
    { id: 'ff_siwis', label: 'French · Female' },
    { id: 'if_sara', label: 'Italian · Female' },
    { id: 'jf_alpha', label: 'Japanese · Female' },
    { id: 'pf_dora', label: 'Portuguese · Female' },
    { id: 'zf_xiaobei', label: 'Chinese · Female' },
  ];

  /* Podcast script -> segments. A line may start with "A:" or "B:"
   * to pick the voice; unmarked lines keep the current voice
   * (starting with A). Consecutive same-voice lines are merged. */
  function parseScript(text) {
    var segs = [];
    var cur = 'A';
    var lines = String(text || '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var m = line.match(/^([AB])\s*[:\-]\s*(.*)$/i);
      if (m) { cur = m[1].toUpperCase(); line = m[2].trim(); if (!line) continue; }
      var last = segs[segs.length - 1];
      if (last && last.voice === cur) last.text += ' ' + line;
      else segs.push({ voice: cur, text: line });
    }
    return segs;
  }

  /* Join float-sample segments with silence gaps -> one Float32Array. */
  function concatSegments(segments, sampleRate, gapSec) {
    var gap = Math.round(sampleRate * (gapSec || 0));
    var total = 0;
    for (var i = 0; i < segments.length; i++) total += segments[i].length;
    if (segments.length > 1) total += gap * (segments.length - 1);
    var out = new Float32Array(total);
    var off = 0;
    for (var j = 0; j < segments.length; j++) {
      out.set(segments[j], off);
      off += segments[j].length + gap;
    }
    return out;
  }

  /* Float samples (-1..1) -> 16-bit PCM WAV bytes. */
  function floatToWavBytes(samples, sampleRate) {
    var n = samples.length;
    var buf = new ArrayBuffer(44 + n * 2);
    var v = new DataView(buf);
    var wstr = function (off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    wstr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); wstr(8, 'WAVE');
    wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    wstr(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, Math.round(s * 32767), true);
    }
    return new Uint8Array(buf);
  }

  window.ONNO_TTS = { VOICES: VOICES, parseScript: parseScript, concatSegments: concatSegments, floatToWavBytes: floatToWavBytes };
})();
