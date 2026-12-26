/* Core Chord Formula Toolkit - offline service worker */
/* NOTE: bump CACHE on every deploy that changes a precached asset. */
const CACHE = "ccf-toolkit-v59";

/* Filled in on Netlify at every deploy by tools/stamp-build.js; always empty in the repo.
   BUILD is also in index.html (<meta name="app-build">) and added to CACHE there.
   HASHES holds each file's SHA-256. */
const BUILD = "";
const HASHES = {};

/* App shell. index.html is always asked for first, so a deploy reaches returning users on their
   next load. Its build says whether this phone already holds that deploy's files: then they come
   from the cache; if not (or when not stamped), from the network. Offline: from the cache.
   Add every new css/ or js/ file here. */
const ASSETS = [
  "./",
  "./index.html",
  "./css/app.css",
  "./css/f7.css",
  "./css/f4.css",
  "./css/f5.css",
  "./css/f3.css",
  "./css/f6.css",
  "./css/songmap.css",
  "./css/strumvis.css",
  "./css/fc.css",
  "./css/fd.css",
  "./css/fl.css",
  "./css/fe.css",
  "./css/f12.css",
  "./css/f10.css",
  "./css/assess.css",
  "./css/fp.css",
  "./css/fm.css",
  "./css/course.css",
  "./css/more.css",
  "./css/onboard.css",
  "./css/f14.css",
  "./css/f15.css",
  "./css/f9.css",
  "./css/tc-review.css",
  "./css/teacher-check.css",
  "./js/ops.js",
  "./js/data.js",
  "./js/core.js",
  "./js/chords.js",
  "./js/songs.js",
  "./js/songbook.js",
  "./js/strum.js",
  "./js/practice.js",
  "./js/fingers.js",
  "./js/ready.js",
  "./js/pending-code.js",
  "./js/account.js",
  "./js/reminders.js",
  "./js/club.js",
  "./js/fd.js",
  "./js/clock.js",
  "./js/strumvis.js",
  "./js/metronome.js",
  "./js/chordlib.js",
  "./js/playalong.js",
  "./js/tunes.js",
  "./js/songmap.js",
  "./js/hear.js",
  "./js/handsfree.js",
  "./js/chordcheck.js",
  "./js/record.js",
  "./js/tc-video.js",
  "./js/tc-review.js",
  "./js/teacher-check.js",
  "./js/mic.js",
  "./js/tuner.js",
  "./js/practice-log.js",
  "./js/lessons.js",
  "./js/exercises.js",
  "./js/drill.js",
  "./js/fp.js",
  "./js/course.js",
  "./js/more.js",
  "./js/tempoladder.js",
  "./js/milestones.js",
  "./js/board.js",
  "./js/routine.js",
  "./js/assess.js",
  "./js/onboard.js",
  "./js/home.js",
  "./js/activity.js",
  "./js/deeplink.js",
  "./js/f9-engine.js",
  "./js/f9.js",
  "./js/main.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png"
];

/* Hosts we are allowed to cache. Everything else (Supabase auth + REST above
   all) must always hit the network: caching an API or auth response pins a
   stale session or a 401 body into the cache permanently. */
const CACHEABLE_HOSTS = [
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

/* The Supabase client bundle: cached for offline use, but revalidated on every
   online load so a returning user is never pinned to an outdated SDK. */
const SDK_HOST = "cdn.jsdelivr.net";

/* ---- stamped install: a file is fetched only if this phone does not hold it yet ---- */
const buildOf = (html) => (/<meta name="app-build" content="([^"]*)">/.exec(html) || [])[1] || "";

const isFile = async (res, hash) => {
  if (!res || !res.ok) return false;
  const d = await crypto.subtle.digest("SHA-256", await res.clone().arrayBuffer());
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("") === hash;
};

/* The version before's cache, then the browser's own copy (the page has just loaded it), then the
   network. The fingerprint decides, so an old copy is never kept; a file that is still wrong stops
   the install, and the browser tries again on the next load. */
const getFile = async (path) => {
  const hash = HASHES[path];
  let res = await caches.match(path);
  if (await isFile(res, hash)) return res;
  res = await fetch(new Request(path, { cache: "force-cache" })).catch(() => null);
  if (await isFile(res, hash)) return res;
  res = await fetch(new Request(path, { cache: "reload" }));
  if (await isFile(res, hash)) return res;
  throw new Error("not this build's file: " + path);
};

const installBuild = async () => {
  const page = await fetch(new Request("./", { cache: "no-cache" }));
  if (!page.ok || buildOf(await page.clone().text()) !== BUILD) throw new Error("not this build's page");
  const files = await Promise.all(Object.keys(HASHES).map(async (p) => [p, await getFile(p)]));
  const c = await caches.open(CACHE);
  await Promise.all(files.map(([p, res]) => c.put(p, res)));
  await c.put("./index.html", page.clone());
  await c.put("./", page);
};

self.addEventListener("install", (e) => {
  e.waitUntil((BUILD ? installBuild() : caches.open(CACHE).then((c) => c.addAll(ASSETS))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const putInCache = (req, res) => {
  if (!res || !res.ok || res.type === "opaque") return res;
  const copy = res.clone();
  caches.open(CACHE).then((c) => { try { c.put(req, copy); } catch (_) {} });
  return res;
};

/* Fresh when online, cached when not. Used for the app shell and the SDK so a
   deploy or an SDK upgrade is picked up on the next load instead of never. */
const networkFirst = (req) =>
  fetch(req).then((res) => putInCache(req, res))
    .catch(() => caches.match(req).then((c) => c || caches.match("./index.html")));

const cacheFirst = (req) =>
  caches.match(req).then((cached) => cached || fetch(req).then((res) => putInCache(req, res)));

/* ---- stamped: the open pages whose index.html is this service worker's own build ----
   Kept in memory only. A page not in it (the service worker was restarted, a browser without
   resultingClientId, a newer deploy) gets its files from the network, which is always right. */
const current = new Set();

const stampedPage = async (req, id) => {
  let res;
  try { res = await fetch(req); }
  catch (_) {
    if (id) current.add(id);
    return (await (await caches.open(CACHE)).match("./index.html")) || Response.error();
  }
  if (id && res.ok && buildOf(await res.clone().text()) === BUILD) current.add(id);
  return res;
};

const stampedFile = async (req, id) => {
  const held = () => caches.open(CACHE).then((c) => c.match(req));
  if (id && current.has(id)) { const res = await held(); if (res) return res; }
  /* never written to the cache: it holds one build's files, whole */
  try { return await fetch(req); } catch (_) { return (await held()) || Response.error(); }
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  const sameOrigin = url.origin === self.location.origin;

  /* Never touch anything else cross-origin - Supabase auth/REST included. */
  if (!sameOrigin && url.hostname !== SDK_HOST && CACHEABLE_HOSTS.indexOf(url.hostname) < 0) return;

  /* Navigations and the app shell: always try the network first, so a fix
     deployed to index.html actually reaches people who already have the PWA. */
  if (req.mode === "navigate" || (sameOrigin && /\/(index\.html)?$/.test(url.pathname))) {
    e.respondWith(BUILD ? stampedPage(req, e.resultingClientId) : networkFirst(req));
    return;
  }

  /* The app's own scripts and styles. Stamped: from the cache when the page is this build,
     else from the network. Not stamped: network-first. Either way a fix in any js/ or css/
     file reaches returning users on their next load. Offline, the cached copy is used. */
  if (sameOrigin && /\.(js|css)$/.test(url.pathname) && !/\/sw\.js$/.test(url.pathname)) {
    if (BUILD) { e.respondWith(stampedFile(req, e.clientId)); return; }
    e.respondWith(fetch(req).then((res) => putInCache(req, res)).catch(() => caches.match(req)));
    return;
  }

  if (url.hostname === SDK_HOST) { e.respondWith(networkFirst(req)); return; }

  e.respondWith(cacheFirst(req));
});
