// Loads files in pieces, many side by side. One connection to a far server is slow, many together are fast.
// A file is { code, id, size }. A plain script, because the pages and the save worker (zip-sw.js) both use it.
(() => {
  const PIECE = 4e6, SMALL = 5e5; // small: for a few photos or a film, so the first bytes come soon
  const RELAY_WAIT = 8000; // a relay that says nothing for this long is left alone
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Trip code → the fast ways for this person. The trip owner loads straight from the owner's own Google Drive: { token, ids }.
  // Friends load through the relay, a helper near them: { relay: { url, pass } }. null: only our server.
  // It lives in memory only and is never written anywhere.
  const grants = new Map();
  function grant(code) {
    if (!grants.has(code)) {
      grants.set(code, fetch(`/api/t/${code}/direct`, { method: "POST" }).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const g = await r.json();
        return g.token || g.relay ? g : null;
      }).catch(() => (grants.delete(code), null)));
    }
    return grants.get(code);
  }

  // The address of a file at the relay. null: there is none, or it did not answer a moment ago.
  const relay = (g, id) => (g?.relay && !(g.down > Date.now()) ? `${g.relay.url}/${id}?p=${g.relay.pass}` : null);

  // Our server gets 8 requests at once from a page, not more: its host takes a flood for an attack and shuts the visitor out.
  // The others wait, and the lowest rank() goes first: 0 is on the screen now, 4 is being saved, 100 may be looked at later.
  const LANES = 8, queue = [];
  let busy = 0;
  const enter = (rank) => (busy < LANES ? void busy++ : new Promise((go) => queue.push({ go, rank })));
  function leave() {
    if (!queue.length) return busy--;
    const ranks = queue.map((q) => q.rank());
    queue.splice(ranks.indexOf(Math.min(...ranks)), 1)[0].go();
  }

  // The bytes from..to of a file, as a list of chunks. After a break it goes on where it stopped.
  // told: called with the length of every new chunk in got.
  async function piece(f, from, to, signal, rank, got = [], told) {
    let at = from, tries = 0, strange = false; // strange: the relay does not know this one file
    do {
      const g = tries < 3 ? await grant(f.code) : null; // the fast way does not answer: take the way through our server
      const drive = g?.ids?.[f.id];
      const near = !drive && !strange && relay(g, f.id);
      let pause = 0;
      const part = at > 0 || to < f.size;
      const stop = new AbortController();
      const abort = () => stop.abort();
      let timer;
      const alive = () => { clearTimeout(timer); timer = setTimeout(abort, near ? RELAY_WAIT : 30_000); }; // nothing came for so long: ask again
      signal.addEventListener("abort", abort);
      // No internet: wait, but never only for the event, as a worker may not hear it.
      if (navigator.onLine === false) await new Promise((go) => { self.addEventListener("online", go, { once: true }); signal.addEventListener("abort", go, { once: true }); setTimeout(go, 3000); });
      if (!drive && !near) await enter(rank);
      try {
        signal.throwIfAborted();
        alive();
        // The relay gets the place in the address: a header would make the browser ask twice.
        const r = await fetch(drive ? `https://www.googleapis.com/drive/v3/files/${drive}?alt=media` : near ? near + (part ? `&r=${at}-${to - 1}` : "") : `/api/t/${f.code}/media/${f.id}`, {
          headers: { ...(drive && { Authorization: `Bearer ${g.token}` }), ...(part && !near && { Range: `bytes=${at}-${to - 1}` }) },
          credentials: drive || near ? "omit" : "same-origin",
          cache: part ? "no-store" : "default", // pieces of one file would wait for each other in the browser's store
          signal: stop.signal,
        });
        if (r.status !== (part ? 206 : 200)) {
          r.body?.cancel();
          if ((drive || near) && r.status === 401 && (await grants.get(f.code)) === g) grants.delete(f.code); // an old key: get a new one
          strange ||= near && r.status === 404;
          if (!drive && !near && [401, 404, 416].includes(r.status)) tries = 9; // asking again cannot help
          throw new Error(`HTTP ${r.status}`);
        }
        for (const reader = r.body.getReader(); ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          alive();
          got.push(value);
          told?.(value.length);
          at += value.length;
          tries = 0;
        }
        if (at < to) throw new Error("The file stopped in the middle");
      } catch (err) {
        if (navigator.onLine !== false || tries > 7) tries++; // being offline is not the file's fault
        if (signal.aborted || tries > 7) throw err;
        if (near && !strange && (tries > 1 || stop.signal.aborted)) g.down = Date.now() + 5 * 60_000; // everything goes through our server for a while
        pause = Math.min(300 * 2 ** tries, 8000);
      } finally {
        if (!drive && !near) leave();
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
      }
      await wait(pause);
    } while (at < to);
    if (at > to) throw new Error("The file is not the one the album knows"); // never save a wrong file
    return got;
  }

  // The pieces of a file.
  function cut(f, { from = 0, to = f.size, step = PIECE } = {}) {
    const list = [];
    do {
      const end = Math.min(to, from + step);
      list.push({ f, from, to: end });
      from = end;
    } while (from < to);
    return list;
  }

  // Loads a list of pieces side by side and gives them in order. room: how many bytes may wait in memory.
  // soft: a piece that cannot come is given as its error, and the others still come. told: see piece().
  async function* load(list, { signal, soft, told, rank = () => 4, room = /Mobi|Android/.test(navigator.userAgent) ? 32e6 : 96e6 } = {}) {
    const stop = new AbortController();
    const abort = () => stop.abort();
    signal?.addEventListener("abort", abort);
    let next = 0, open = 0, held = 0;
    try {
      const lanes = list.length && (await grant(list[0].f.code)) ? 20 : LANES;
      const fill = () => {
        while (!stop.signal.aborted && next < list.length && open < lanes && (!held || held + list[next].to - list[next].from <= room)) {
          const p = list[next++];
          open++;
          held += p.to - p.from;
          p.data = piece(p.f, p.from, p.to, stop.signal, rank, [], told).finally(() => { open--; fill(); });
          p.data.catch(() => {}); // told below, when its turn comes
        }
      };
      for (const p of list) {
        fill();
        const data = await (soft ? p.data.catch((err) => err) : p.data);
        p.data = null;
        yield data;
        held -= p.to - p.from;
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      abort();
    }
  }

  // Whole files one after another, for the ZIP. A file that cannot come stops the ZIP: better none than a broken one.
  // lost: a list for files that are not in the album any more. They are left out, and only then the ZIP goes on without them.
  async function* forZip(files, lost, told) {
    const cuts = files.map((f) => cut(f));
    const all = load(cuts.flat(), { soft: true, told });
    const get = async () => { const { value } = await all.next(); if (value instanceof Error) throw value; return value; };
    async function* take(first, n) { yield* first; while (--n) yield* await get(); }
    try {
      for (const [i, f] of files.entries()) {
        const first = (await all.next()).value;
        if (first instanceof Error) {
          if (!lost || first.message !== "HTTP 404") throw first;
          lost.push(f);
          for (let n = cuts[i].length; --n; ) await all.next();
          continue;
        }
        yield { name: f.path, input: take(first, cuts[i].length), size: f.size, lastModified: new Date(f.lastModified) };
      }
    } finally {
      all.return();
    }
  }

  // A film. The player often drops its request and asks again from another place, so the parts are kept and used again.
  // Before anybody plays it, its first 2 MB come. Then the next 16 MB are always on their way.
  function film(f) {
    const KEEP = 128;
    const kept = new Map(); // part number → { got, left, error, stop, wanted, waiting }
    let open = 0, at = 0, ahead = 4, lanes = LANES;
    grant(f.code).then((g) => { if (g) lanes = 20; });
    const start = (n) => {
      const to = Math.min(f.size, (n + 1) * SMALL);
      const p = { got: [], left: to - n * SMALL, stop: new AbortController(), wanted: 0, waiting: [] };
      const told = (more = 0) => { p.left -= more; for (const go of p.waiting.splice(0)) go(); };
      kept.set(n, p);
      open++;
      piece(f, n * SMALL, to, p.stop.signal, () => (ahead === 4 ? 100 : Math.max(0, n - at)), p.got, told)
        .catch((err) => { p.error = err; if (kept.get(n) === p) kept.delete(n); })
        .finally(() => { told(); open--; fill(); });
    };
    const near = (n) => n >= at && n < at + ahead;
    const fill = () => {
      for (const [n, p] of kept) {
        if (near(n) || p.wanted) continue;
        if (p.left > 0) { kept.delete(n); p.stop.abort(); } else if (kept.size > KEEP) kept.delete(n);
      }
      for (let n = at; near(n) && n * SMALL < f.size && open < lanes; n++) if (!kept.has(n)) start(n);
    };
    fill();
    return {
      // What has come of the film from this place on, up to the end of its part. Waits until there is something.
      async from(place) {
        const n = Math.floor(place / SMALL);
        at = n;
        ahead = 32;
        if (!kept.has(n)) start(n);
        const p = kept.get(n);
        p.wanted++;
        fill();
        try {
          for (;;) {
            let here = n * SMALL;
            const chunks = [];
            for (const c of p.got) {
              if (here + c.length > place) chunks.push(c.slice(Math.max(0, place - here))); // a copy: the kept one is used again
              here += c.length;
            }
            if (chunks.length) return chunks;
            if (p.error) throw p.error;
            await new Promise((go) => p.waiting.push(go));
          }
        } finally {
          p.wanted--;
        }
      },
      end() { at = Infinity; fill(); kept.clear(); },
    };
  }

  globalThis.pieces = { PIECE, SMALL, grants, grant, relay, cut, load, forZip, film };
})();
