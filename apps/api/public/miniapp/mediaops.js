/* Onno AI — media operation definitions (Universal Workspace, Stage 5).
 *
 * Pure command builders for the ffmpeg.wasm engine: given an op, the
 * input file names (as written into the wasm filesystem) and options,
 * produce the exact ffmpeg argument list + output descriptor. These
 * builders are deliberately free of DOM/wasm dependencies so the SAME
 * code that runs in the browser is validated against a real ffmpeg
 * binary in the test suite — no command ships unproven.
 *
 * Canvas image ops need no builder (direct Canvas API calls in app.js).
 */
(function () {
  function atempoChain(speed) {
    // atempo accepts 0.5..2.0 per instance in the ffmpeg core build;
    // chain instances for wider ranges.
    var parts = [];
    var s = speed;
    while (s > 2) { parts.push('atempo=2'); s /= 2; }
    while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
    parts.push('atempo=' + String(Math.round(s * 1000) / 1000));
    return parts.join(',');
  }

  var FX = {
    fadein: 'afade=t=in:st=0:d=3',
    bass: 'bass=g=8',
    treble: 'treble=g=6',
    reverse: 'areverse',
    normalize: 'loudnorm',
    denoise: 'afftdn',
  };

  function buildFfmpeg(op, inputs, o) {
    o = o || {};
    var in0 = inputs[0];
    var num = function (v, d) { var n = Number(v); return isFinite(n) ? n : d; };
    switch (op) {
      case 'trim': {
        var args = [];
        var start = num(o.start, 0);
        if (start > 0) args.push('-ss', String(start));
        args.push('-i', in0);
        if (num(o.dur, 0) > 0) args.push('-t', String(num(o.dur, 0)));
        args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', 'out.mp4');
        return { args: args, out: 'out.mp4', outMime: 'video/mp4' };
      }
      case 'merge': {
        var list = inputs.map(function (n) { return "file '" + n + "'"; }).join('\n');
        return { args: ['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'out.mp4'], out: 'out.mp4', outMime: 'video/mp4', preFiles: { 'list.txt': list } };
      }
      case 'convert':
        return { args: ['-i', in0, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', 'out.mp4'], out: 'out.mp4', outMime: 'video/mp4' };
      case 'extractAudio':
        return { args: ['-i', in0, '-vn', '-c:a', 'libmp3lame', '-q:a', '4', 'out.mp3'], out: 'out.mp3', outMime: 'audio/mpeg' };
      case 'mute':
        return { args: ['-i', in0, '-an', '-c:v', 'copy', 'out.mp4'], out: 'out.mp4', outMime: 'video/mp4' };
      case 'speed': {
        var sp = num(o.speed, 1.25);
        var fc = '[0:v]setpts=PTS/' + sp + '[v];[0:a]' + atempoChain(sp) + '[a]';
        return { args: ['-i', in0, '-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', 'out.mp4'], out: 'out.mp4', outMime: 'video/mp4' };
      }
      case 'resize': {
        var w = Math.max(16, Math.round(num(o.width, 640)));
        return { args: ['-i', in0, '-vf', 'scale=' + w + ':-2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', 'out.mp4'], out: 'out.mp4', outMime: 'video/mp4' };
      }
      case 'gif':
        return { args: ['-i', in0, '-vf', 'fps=10,scale=480:-1:flags=lanczos', 'out.gif'], out: 'out.gif', outMime: 'image/gif' };
      case 'thumb': {
        var at = num(o.at, 1);
        return { args: ['-ss', String(at), '-i', in0, '-frames:v', '1', '-q:v', '3', 'out.jpg'], out: 'out.jpg', outMime: 'image/jpeg' };
      }
      case 'aTrim': {
        var a2 = [];
        var s2 = num(o.start, 0);
        if (s2 > 0) a2.push('-ss', String(s2));
        a2.push('-i', in0);
        if (num(o.dur, 0) > 0) a2.push('-t', String(num(o.dur, 0)));
        a2.push('-c', 'copy', 'out' + (o.ext || '.mp3'));
        return { args: a2, out: 'out' + (o.ext || '.mp3'), outMime: o.mime || 'audio/mpeg' };
      }
      case 'aMerge': {
        var list2 = inputs.map(function (n) { return "file '" + n + "'"; }).join('\n');
        var out2 = 'out' + (o.ext || '.mp3');
        return { args: ['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', out2], out: out2, outMime: o.mime || 'audio/mpeg', preFiles: { 'list.txt': list2 } };
      }
      case 'aConvert': {
        var fmt = o.format || 'mp3';
        if (fmt === 'wav') return { args: ['-i', in0, '-c:a', 'pcm_s16le', 'out.wav'], out: 'out.wav', outMime: 'audio/wav' };
        if (fmt === 'm4a') return { args: ['-i', in0, '-c:a', 'aac', '-b:a', '160k', 'out.m4a'], out: 'out.m4a', outMime: 'audio/mp4' };
        return { args: ['-i', in0, '-c:a', 'libmp3lame', '-q:a', '4', 'out.mp3'], out: 'out.mp3', outMime: 'audio/mpeg' };
      }
      case 'aVolume': {
        var f = num(o.factor, 1.5);
        return { args: ['-i', in0, '-af', 'volume=' + f, '-c:a', 'libmp3lame', '-q:a', '4', 'out.mp3'], out: 'out.mp3', outMime: 'audio/mpeg' };
      }
      case 'aFx': {
        var fx = FX[o.effect || 'fadein'] || FX.fadein;
        return { args: ['-i', in0, '-af', fx, '-c:a', 'libmp3lame', '-q:a', '4', 'out.mp3'], out: 'out.mp3', outMime: 'audio/mpeg' };
      }
      default:
        return null;
    }
  }

  window.ONNO_MEDIA = { buildFfmpeg: buildFfmpeg, atempoChain: atempoChain, FX: FX };
})();
