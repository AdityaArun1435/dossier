// Shared helpers for the news function: build Google News RSS URLs and parse the feed.
import { trust } from "./trusted.js";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decode(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in ENT ? ENT[n.toLowerCase()] : m))
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};

export function googleNewsUrl(q, days = 1) {
  const d = Math.min(Math.max(parseInt(days, 10) || 1, 1), 90);
  const query = `${q} when:${d}d`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
}

export function parseRss(xml, limit = 10, opts = {}) {
  const items = [];
  const seen = new Set();
  const blocks = String(xml || "").match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const b of blocks) {
    let title = decode(tag(b, "title"));
    const source = decode(tag(b, "source"));
    const srcUrl = (b.match(/<source[^>]*url="([^"]+)"/i) || [])[1] || "";
    const level = trust(srcUrl, opts.own || []);
    if (opts.trustedOnly && !level) continue;
    // Google appends " - Source" to titles; strip it when it matches the source.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    const link = decode(tag(b, "link"));
    const pub = decode(tag(b, "pubDate"));
    const time = Date.parse(pub);
    if (!title || !/^https:\/\//.test(link)) continue;
    if (opts.since && Number.isFinite(time) && time < opts.since) continue;
    const key = title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    let site = ""; try { site = srcUrl ? new URL(srcUrl).hostname.replace(/^www\./, "") : ""; } catch {}
    items.push({ title, link, source: source || "News", site: site || undefined, time: Number.isFinite(time) ? time : null, release: level === "release" || undefined, official: level === "official" || undefined });
  }
  items.sort((a, b) => (b.time || 0) - (a.time || 0));
  return items.slice(0, limit);
}

export function cleanQuery(q) {
  return String(q || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}
