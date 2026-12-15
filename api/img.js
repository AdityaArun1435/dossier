// GET /api/img?u=<article link>
// Finds the story's own main picture (its og:image) and redirects to it, so a page can use
// <img src="/api/img?u=..."> directly. Google News links are resolved to the publisher's page first.
// Any failure answers 404, and the page simply shows no picture.

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function get(url, opts = {}, ms = 6000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  // Full browser headers: some publishers turn away requests that don't look like a browser.
  const H = { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8", "Accept-Language": "en-IN,en;q=0.9", "Upgrade-Insecure-Requests": "1", "Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none" };
  try {
    // Follow redirects one hop at a time, checking each address, so a public page can't bounce us to an internal one.
    let u = url;
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetch(u, { ...opts, headers: { ...H, ...(opts.headers || {}) }, signal: ctrl.signal, redirect: "manual" });
      const loc = r.status >= 300 && r.status < 400 && r.headers.get("location");
      if (!loc) { try { Object.defineProperty(r, "url", { value: u }); } catch {} return r; }
      u = new URL(loc, u).href;
      if (!publicHttps(u)) throw new Error("redirect to a non-public address");
      if (opts.method === "POST") opts = { ...opts, method: "GET", body: undefined };
    }
    throw new Error("too many redirects");
  }
  finally { clearTimeout(t); }
}

// Publisher pages and images must be public https addresses, never internal ones.
export function publicHttps(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:") return false;
    const h = x.hostname.toLowerCase().replace(/\.$/, "");
    if (h === "localhost" || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(h) || /(^|\.)(nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me)$/.test(h) || /^[\d.]+$/.test(h) || h.includes(":") || /^0x/i.test(h)) return false;
    return h.includes(".");
  } catch { return false; }
}

// A Google News article id -> the publisher's URL, through Google's own decoding endpoint.
export async function resolveGoogle(link) {
  const id = (new URL(link).pathname.match(/\/(?:rss\/)?articles\/([^/?]+)/) || [])[1];
  if (!id) return "";
  const page = await get(`https://news.google.com/articles/${id}`);
  if (!page.ok) return "";
  const html = await page.text();
  const sig = (html.match(/data-n-a-sg="([^"]+)"/) || [])[1], ts = (html.match(/data-n-a-ts="([^"]+)"/) || [])[1];
  if (!sig || !ts) return "";
  const inner = JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(ts), sig]);
  const body = "f.req=" + encodeURIComponent(JSON.stringify([[["Fbv4je", inner, null, "generic"]]]));
  const r = await get("https://news.google.com/_/DotsSplashUi/data/batchexecute", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body });
  if (!r.ok) return "";
  return parseBatch(await r.text());
}
export function parseBatch(text) {
  try {
    const json = JSON.parse(String(text).split("\n\n")[1] || String(text).replace(/^\)\]\}'\s*/, ""));
    const row = json.find(x => Array.isArray(x) && x[1] === "Fbv4je") || json[0];
    const url = JSON.parse(row[2])[1];
    return typeof url === "string" ? url : "";
  } catch { return ""; }
}

// The page's main picture: og:image, then twitter:image, then a linked image_src.
export function pickImage(html, base) {
  const head = String(html).slice(0, 300000);
  const metas = head.match(/<meta\b[^>]*>/gi) || [];
  const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i")) || []).slice(2).find(v => v != null) || "";
  const want = ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"];
  for (const key of want) {
    const m = metas.find(t => (attr(t, "property") || attr(t, "name")).toLowerCase() === key);
    const v = m && attr(m, "content").replace(/&amp;/g, "&").trim();
    // Publisher logos and default share cards are not pictures of the story: skip them and try the next tag.
    const file = v ? v.split(/[?#]/)[0].toLowerCase() : "";
    if (v && /(^|[\/_.-])(logo|logos|favicon|icon|icons|default|placeholder|fallback|og-image|share-image|social-share|brand-?logo)([\/_.-]|$)/.test(file)) continue;
    if (v) { try { const u = new URL(v, base).href.replace(/^http:/, "https:"); if (publicHttps(u)) return u; } catch {} }
  }
  const link = (head.match(/<link\b[^>]*rel=["']image_src["'][^>]*>/i) || [])[0];
  if (link) { try { const u = new URL(attr(link, "href"), base).href; if (publicHttps(u)) return u; } catch {} }
  return "";
}

// The JSON-LD "image" many news sites publish, for pages whose og:image is missing or a logo.
export function ldImage(html, base) {
  for (const m of String(html).matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = o => { if (!o || typeof o !== "object") return ""; if (Array.isArray(o)) { for (const x of o) { const r = walk(x); if (r) return r; } return ""; }
        const im = o.image || o.thumbnailUrl; const u = typeof im === "string" ? im : Array.isArray(im) ? (typeof im[0] === "string" ? im[0] : im[0] && im[0].url) : im && im.url;
        if (u && !/logo/i.test(u)) return u; return walk(o["@graph"]); };
      const u = walk(JSON.parse(m[1])); if (u) { const x = new URL(u, base).href; if (publicHttps(x)) return x; }
    } catch {}
  }
  return "";
}
// Last resort: Bing News carries a picture for most stories, even from publishers that block us. Matched by headline.
export function bingImage(xml) {
  const m = String(xml).match(/<News:Image>([^<]+)<\/News:Image>/i) || String(xml).match(/<enclosure[^>]+url="([^"]+)"/i);
  if (!m) return "";
  const u = m[1].replace(/&amp;/g, "&").replace(/^http:/, "https:");
  return publicHttps(u) ? (/bing\.(com|net)\/th/.test(u) ? `${u}${u.includes("?") ? "&" : "?"}w=800&h=450&c=7` : u) : "";
}
async function fromBing(title) {
  const t = String(title || "").replace(/\s+[-|–]\s+[^-|–]{2,40}$/, "").slice(0, 150);
  if (t.length < 12) return "";
  const r = await get(`https://www.bing.com/news/search?q=${encodeURIComponent(`"${t}"`)}&format=rss`, { headers: { Accept: "application/rss+xml,text/xml" } }).catch(() => null);
  return r && r.ok ? bingImage(await r.text()) : "";
}

export default async function handler(req, res) {
  const u = String(req.query.u || ""), title = String(req.query.t || "");
  const miss = (s = 404) => { res.setHeader("Cache-Control", "public, s-maxage=3600"); return res.status(s).end(); };
  const send = img => { res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400"); res.setHeader("Location", img); return res.status(302).end(); };
  if (!publicHttps(u)) return miss(400);
  try {
    let page = u;
    if (/^https:\/\/news\.google\.com\//.test(u)) page = await resolveGoogle(u).catch(() => "");
    if (page && publicHttps(page)) {
      const r = await get(page).catch(() => null);
      if (r && r.ok && /html/i.test(r.headers.get("content-type") || "")) {
        const html = await r.text(), base = r.url || page;
        const img = pickImage(html, base) || ldImage(html, base);
        // Pictures of a story don't change: keep the answer at the edge for a day.
        if (img) return send(img);
      }
    }
    const b = await fromBing(title);
    return b ? send(b) : miss();
  } catch { return miss(); }
}
