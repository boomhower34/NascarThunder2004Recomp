(() => {
  const $ = id => document.getElementById(id), list = $("musicList");
  let tracks = [];
  const preparing = new Set();
  const error = e => { $("musicStatus").textContent = e.message || String(e); };
  async function request(url, options) {
    const res = await fetch(url, options), data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  async function refresh() {
    tracks = (await request("/api/music")).tracks;
    list.replaceChildren();
    if (!tracks.length) { const row = document.createElement("li"); row.textContent = "No tracks added yet."; list.append(row); }
    for (const track of tracks) {
      const row = document.createElement("li"), name = document.createElement("span"), remove = document.createElement("button");
      name.textContent = track.name + (track.prepared ? " (ready for game)" : " (needs preparation)"); remove.className = "btn danger"; remove.textContent = "Remove";
      remove.onclick = async () => {
        if (!confirm(`Remove ${track.name} from the music library?`)) return;
        try {
          await request("/api/music/track?id=" + encodeURIComponent(track.id), { method: "DELETE" });
          await refresh();
        } catch (e) { error(e); }
      };
      row.append(name, " ", remove);
      const prepareButton = document.createElement("button");
      prepareButton.className = "btn"; prepareButton.textContent = track.prepared ? "Re-prepare" : "Prepare";
      prepareButton.disabled = preparing.has(track.id);
      prepareButton.onclick = async () => { prepareButton.disabled = true; try { await prepare(track.id, track.name); await refresh(); } catch (e) { error(e); prepareButton.disabled = false; } };
      row.append(" ", prepareButton);
      list.append(row);
    }
  }
  async function prepare(id, name) {
    if (preparing.has(id)) throw new Error(`${name} is already being prepared.`);
    preparing.add(id);
    $("musicStatus").textContent = "Decoding: " + name;
    let audio;
    try {
      const response = await fetch("/api/music/track?id=" + encodeURIComponent(id));
      if (!response.ok) throw new Error(`Could not read ${name} (${response.status}).`);
      audio = new AudioContext({ sampleRate: 44100 });
      const decoded = await audio.decodeAudioData(await response.arrayBuffer());
      if (!decoded.length || decoded.duration > 20 * 60) throw new Error(`${name}: tracks must be at most 20 minutes long.`);
      const left = decoded.getChannelData(0).slice(), right = decoded.getChannelData(decoded.numberOfChannels > 1 ? 1 : 0).slice();
      $("musicStatus").textContent = "Preparing for game: " + name;
      const result = await new Promise((resolve, reject) => {
        const worker = new Worker("/music-encode.mjs", { type: "module" });
        worker.onmessage = e => { worker.terminate(); e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.result); };
        worker.onerror = e => { worker.terminate(); reject(new Error(e.message || "Music conversion failed.")); };
        worker.postMessage({ left: left.buffer, right: right.buffer, rate: decoded.sampleRate }, [left.buffer, right.buffer]);
      });
      await request("/api/music/encoded?id=" + encodeURIComponent(id), { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: result });
      $("musicStatus").textContent = `${name} is ready for the game. Restart the game to hear it.`;
    } finally { try { if (audio) await audio.close(); } finally { preparing.delete(id); } }
  }
  $("musicFiles").onchange = async e => {
    const files = Array.from(e.target.files);
    $("musicFiles").disabled = true;
    try {
      for (const file of files) {
        $("musicStatus").textContent = "Adding: " + file.name;
        const track = await request("/api/music?name=" + encodeURIComponent(file.name), { method: "POST", headers: { "content-type": "audio/mpeg" }, body: file });
        await prepare(track.id, track.name);
      }
      $("musicStatus").textContent = "Tracks are ready for the game. Restart the game to hear them.";
    } catch (err) { error(err); }
    finally { e.target.value = ""; $("musicFiles").disabled = false; try { await refresh(); } catch (err) { error(err); } }
  };
  (async () => {
    await refresh();
    for (const track of tracks.filter(t => !t.prepared)) {
      try { await prepare(track.id, track.name); } catch (e) { error(e); }
      await refresh();
    }
  })().catch(error);
})();
