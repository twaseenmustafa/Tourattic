// Makes a whole ZIP before the browser's downloads hear of it, so there it is saved in one go. The ZIP grows on the disk, not in memory.
importScripts("/vendor/client-zip-2.6.0.js", "/pieces.js"); // downloadZip (client-zip 2.6.0, MIT), pieces

const HOUR = 3_600_000;

// Where the bytes go. What an earlier visit left there goes first.
async function onDisk(id) {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("zips", { create: true });
  for await (const [name, h] of dir.entries()) if ((await h.getFile()).lastModified < Date.now() - HOUR) await dir.removeEntry(name).catch(() => {});
  const handle = await dir.getFileHandle(id, { create: true }), file = await handle.createSyncAccessHandle();
  let at = 0;
  return {
    write(chunk) {
      if (file.write(chunk, { at }) !== chunk.length) throw new Error("disk full");
      at += chunk.length;
    },
    done() { file.flush(); file.close(); return handle.getFile(); },
  };
}
function inMemory() {
  const parts = [];
  let few = [], size = 0;
  const pack = () => { parts.push(new Blob(few)); few = []; size = 0; }; // a browser puts big blobs on the disk by itself
  return { write(chunk) { few.push(chunk); if ((size += chunk.length) > 16e6) pack(); }, done() { pack(); return new Blob(parts); } };
}

self.onmessage = async ({ data: { id, files, grant, disk } }) => {
  try {
    if (grant) pieces.grants.set(files[0].code, Promise.resolve(grant));
    const out = disk ? await onDisk(id) : inMemory();
    const lost = []; // deleted by somebody while this was going on
    let bytes = 0, last = 0;
    const told = (more) => {
      bytes += more;
      if (Date.now() - last > 150) { last = Date.now(); postMessage({ bytes }); }
    };
    const reader = downloadZip(pieces.forZip(files, lost, told)).body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(value);
    }
    const file = await out.done();
    const kept = files.filter((f) => !lost.includes(f));
    if (!kept.length) throw new Error("They are not in the album any more.");
    // The length a perfect ZIP of these files must have.
    const want = Number(downloadZip([], { metadata: kept.map((f) => ({ name: f.path, size: f.size })) }).headers.get("Content-Length"));
    if (file.size !== want) throw new Error("The ZIP is not complete. Try again.");
    postMessage({ file, lost: lost.length });
  } catch (err) {
    postMessage({ error: String(err?.message || err), full: err?.name === "QuotaExceededError" || err?.message === "disk full" });
  }
};
