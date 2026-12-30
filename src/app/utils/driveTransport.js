// Browser transport for uploadQueue: raw XHR, because fetch has no upload progress events.

const STALL_MS = 25_000; // nothing moves for this long: the connection is dead, ask again (it continues where it stopped)
const ANSWER_MS = 90_000; // everything is there, and Google puts a big file together

function send(method, url, { body = null, headers = {}, onBytes } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer;
    const arm = (ms = STALL_MS) => {
      clearTimeout(timer);
      timer = setTimeout(() => xhr.abort(), ms);
    };
    xhr.open(method, url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      arm();
      onBytes?.(e.loaded);
    };
    xhr.upload.onload = () => arm(ANSWER_MS);
    xhr.onload = () => {
      clearTimeout(timer);
      let json = null;
      try {
        json = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {}
      resolve({ status: xhr.status, range: xhr.getResponseHeader("Range"), location: xhr.getResponseHeader("Location"), body: json });
    };
    xhr.onerror = xhr.onabort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Network connection lost"), { network: true }));
    };
    arm();
    xhr.send(body);
  });
}

export function putChunk(url, blob, start, total, onBytes) {
  const range = blob.size ? `bytes ${start}-${start + blob.size - 1}/${total}` : `bytes */${total}`;
  return send("PUT", url, { body: blob, headers: { "Content-Range": range }, onBytes });
}

export function queryStatus(url, total) {
  return send("PUT", url, { headers: { "Content-Range": `bytes */${total}` } });
}

export const waitForOnline = () => new Promise((r) => window.addEventListener("online", r, { once: true }));
export const isOnline = () => navigator.onLine !== false;
