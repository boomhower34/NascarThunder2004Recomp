// Encode stereo PCM into the game's SCHl/SCCl/SCDl EA ADPCM stream format.
export function encodeMusic(left, right, rate) {
  if (!left.length || left.length !== right.length || !Number.isInteger(rate) || rate < 8000 || rate > 48000) throw new Error("Unsupported decoded audio.");
  const frames = Math.ceil(left.length / 28) * 28, packetFrames = 2940;
  const parts = [], chunk = (tag, size) => { const b = new Uint8Array(size), v = new DataView(b.buffer); for (let i = 0; i < 4; i++) b[i] = tag.charCodeAt(i); v.setUint32(4, size, true); return b; };
  const header = chunk("SCHl", 48);
  header.set([0x50,0x54,7,0,6,1,0x65,0x0b,1,2,0xfd,0x85,4], 8);
  new DataView(header.buffer).setUint32(21, frames, false);
  header.set([0x82,1,2,0x84,3], 25);
  header[30] = rate >>> 16; header[31] = rate >>> 8; header[32] = rate;
  header.set([0xa0,1,10,0x8c,1,0x24,0x9c,2,0xf8,0,0x9d,2,8,0,0xff], 33);
  parts.push(header);
  const count = chunk("SCCl", 12); new DataView(count.buffer).setUint32(8, Math.ceil(frames / packetFrames), true); parts.push(count);
  const history = [[0, 0], [0, 0]];
  for (let start = 0; start < frames; start += packetFrames) {
    const n = Math.min(packetFrames, frames - start), channelSize = Math.ceil((4 + n / 28 * 15) / 4) * 4;
    const b = chunk("SCDl", 20 + 2 * channelSize), v = new DataView(b.buffer);
    v.setUint32(8, n, true); v.setUint32(12, 0, true); v.setUint32(16, channelSize, true);
    for (let c = 0; c < 2; c++) {
      const pcm = c ? right : left; let at = 20 + c * channelSize + 4, [cur, prev] = history[c];
      v.setInt16(20 + c * channelSize, cur, true); v.setInt16(22 + c * channelSize, prev, true);
      const coefs = [[0, 0], [240, 0], [460, -208], [392, -220]];
      for (let i = 0; i < n; i += 28) {
        let best = Infinity, predictor = 0;
        for (let k = 0; k < coefs.length; k++) {
          let peak = 0, x = cur, y = prev;
          for (let j = 0; j < 28; j++) {
            const s = Math.round((pcm[start + i + j] || 0) * 32767);
            peak = Math.max(peak, Math.abs(s - (x * coefs[k][0] + y * coefs[k][1]) / 256)); y = x; x = s;
          }
          if (peak < best) { best = peak; predictor = k; }
        }
        let shift = 12; while (shift > 0 && best > 7 * 2 ** (12 - shift)) shift--;
        const scale = 2 ** (12 - shift), [c1, c2] = coefs[predictor]; b[at++] = predictor << 4 | shift;
        const sample = k => {
          const target = Math.round((pcm[start + i + k] || 0) * 32767), pred = (cur * c1 + prev * c2) / 256;
          const nib = Math.max(-8, Math.min(7, Math.round((target - pred) / scale)));
          const decoded = Math.max(-32768, Math.min(32767, Math.floor((nib * scale * 256 + cur * c1 + prev * c2) / 256)));
          prev = cur; cur = decoded; return nib & 15;
        };
        for (let j = 0; j < 28; j += 2) {
          b[at++] = sample(j) << 4 | sample(j + 1);
        }
      }
      history[c] = [cur, prev];
    }
    parts.push(b);
  }
  parts.push(chunk("SCEl", 8));
  const result = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0)); let at = 0;
  for (const p of parts) { result.set(p, at); at += p.length; }
  return result;
}

if (typeof self !== "undefined" && typeof self.postMessage === "function" && typeof document === "undefined") {
  self.onmessage = e => {
    try { const result = encodeMusic(new Float32Array(e.data.left), new Float32Array(e.data.right), e.data.rate); self.postMessage({ result: result.buffer }, [result.buffer]); }
    catch (err) { self.postMessage({ error: err.message }); }
  };
}
