// GET /api/img?u=<article link>
// Finds the story's own main picture (its og:image) and redirects to it, so a page can use
// <img src="/api/img?u=..."> directly. Google News links are resolved to the publisher's page first.
// Any failure answers 404, and the page simply shows no picture.

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function get(url, opts = {}, ms = 6000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, headers: { "User-Agent": UA, "Accept-Language": "en", ...(opts.headers || {}) }, signal: ctrl.signal, redirect: "follow" }); }
  finally { clearTimeout(t); }
}

// Publisher pages and images must be public https addresses, never internal ones.
export function publicHttps(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:") return false;
    const h = x.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return false;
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
    // Publisher logos and default share cards are not pictures of the story.
    if (v && /logo|default|placeholder|fallback|brand|favicon|og-image|share-image|social-share|icon/i.test(v)) return "";
    if (v) { try { const u = new URL(v, base).href.replace(/^http:/, "https:"); if (publicHttps(u)) return u; } catch {} }
  }
  const link = (head.match(/<link\b[^>]*rel=["']image_src["'][^>]*>/i) || [])[0];
  if (link) { try { const u = new URL(attr(link, "href"), base).href; if (publicHttps(u)) return u; } catch {} }
  return "";
}

export default async function handler(req, res) {
  const u = String(req.query.u || "");
  const miss = (s = 404) => { res.setHeader("Cache-Control", "public, s-maxage=3600"); return res.status(s).end(); };
  if (!publicHttps(u)) return miss(400);
  try {
    let page = u;
    if (/^https:\/\/news\.google\.com\//.test(u)) page = await resolveGoogle(u);
    if (!page || !publicHttps(page)) return miss();
    const r = await get(page);
    if (!r.ok || !/html/i.test(r.headers.get("content-type") || "")) return miss();
    const img = pickImage(await r.text(), r.url || page);
    if (!img) return miss();
    // Pictures of a story don't change: keep the answer at the edge for a day.
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    res.setHeader("Location", img);
    return res.status(302).end();
  } catch { return miss(); }
}
