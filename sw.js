/* Scribble offline support (GitHub Pages version only; the claude.ai version never registers it).
   - The page itself: network first, so a new version shows as soon as you're online; if the
     network is off or slower than 4 seconds, the last saved copy opens instead.
   - Icons, manifest and the video's poster image: saved on first visit, refreshed in the background.
   - Fonts from Google Fonts: saved after first use, so the app looks the same offline.
   - The walkthrough video isn't saved (3 MB, and video uses range requests); it just won't play offline.
   Lessons themselves live in the browser's storage, not here, and are never touched by this file. */
const CACHE = "scribble-v1";
const FONTS = "scribble-fonts-v1";
const SHELL = ["./", "manifest.webmanifest", "icons/favicon.svg", "icons/favicon-32.png", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/icon.svg", "media/walkthrough-poster.jpg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("scribble-") && k !== CACHE && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), ms));

async function page(req) {
  const cache = await caches.open(CACHE);
  const net = fetch(req, { cache: "no-cache" }).then(res => {
    if (res.ok) cache.put("./", res.clone());
    return res;
  });
  try {
    return await Promise.race([net, timeout(4000)]);
  } catch (err) {
    const saved = await cache.match("./");
    if (saved) return saved;
    return net; // nothing saved yet: wait for the network after all
  }
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const saved = await cache.match(req);
  const net = fetch(req).then(res => {
    if (res.ok || res.type === "opaque") cache.put(req, res.clone());
    return res;
  }).catch(() => saved || Response.error());
  return saved || net;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.mode === "navigate" && url.origin === location.origin) { e.respondWith(page(req)); return; }
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { e.respondWith(staleWhileRevalidate(req, FONTS)); return; }
  if (url.origin !== location.origin || /\.mp4$/.test(url.pathname) || req.headers.has("range")) return;
  e.respondWith(staleWhileRevalidate(req, CACHE));
});
