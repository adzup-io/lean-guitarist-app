#!/usr/bin/env node
/* Run by Netlify on every deploy (netlify.toml), and by the click-test workflow. It writes into the
   deployed copy, never into the repo:
     - index.html: <meta name="app-build" content="<build>">
     - sw.js: the same build, also added to the cache's name, and a fingerprint (SHA-256) of every file in ASSETS.
   With these the service worker can tell that a phone already holds the files of the version that is live,
   and does not ask Netlify for them again (each request uses the account's credits; 25 Dec 2026).
   The build is made from the files themselves, so a deploy that changes no app file changes nothing on a phone.
   Not stamped (a local copy), sw.js asks the network for every file on every load.
   Usage: node tools/stamp-build.js [folder]   (default: this repo) */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const read = (f) => fs.readFileSync(path.join(root, f));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const stop = (why) => { console.error("stamp-build: " + why); process.exit(1); };

const META = '<meta name="app-build" content="">', BUILD = 'const BUILD = "";', HASHES = "const HASHES = {};";
let html = read("index.html").toString(), sw = read("sw.js").toString();
if (html.split(META).length !== 2) stop("index.html must hold " + META + " once, empty (already stamped?)");
if (sw.split(BUILD).length !== 2 || sw.split(HASHES).length !== 2) stop("sw.js must hold the empty BUILD and HASHES lines once (already stamped?)");

const CACHE = /const CACHE = "([^"]+)";/;
if (!CACHE.test(sw)) stop("no CACHE line in sw.js");
const list = (sw.match(/const ASSETS = \[([\s\S]*?)\];/) || [])[1];
if (!list) stop("no ASSETS list in sw.js");
const assets = [...list.matchAll(/"\.\/([^"]*)"/g)].map((m) => m[1]);
const used = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
const missing = used.filter((f) => !assets.includes(f));
if (missing.length) stop("in index.html but not in ASSETS in sw.js: " + missing.join(", "));

const hashes = {};
for (const f of assets) if (f && f !== "index.html") hashes["./" + f] = sha(read(f));
const build = sha(html + "\n" + sw + "\n" + JSON.stringify(hashes)).slice(0, 16);
/* function replacements: a "$" in the text is never read as a pattern */
fs.writeFileSync(path.join(root, "index.html"), html.replace(META, () => META.replace('""', '"' + build + '"')));
fs.writeFileSync(path.join(root, "sw.js"), sw.replace(CACHE, (_, v) => 'const CACHE = "' + v + "-" + build + '";').replace(BUILD, () => 'const BUILD = "' + build + '";').replace(HASHES, () => "const HASHES = " + JSON.stringify(hashes) + ";"));
console.log("stamp-build: build " + build + ", " + Object.keys(hashes).length + " files");
