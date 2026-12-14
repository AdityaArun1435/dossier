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

// Pages that are not news: quote pages, market-talk roundups, week-ahead calendars, live blogs.
const JUNK = /stock price, news, quote|quote (&|and) history|\bmarket talk\b|^week ahead\b|\bweek ahead for\b|^(watch|video|live|in pics|photos?)\s*[:|]|\blive (updates?|blog)\b|\bhoroscope\b|\b(quordle|wordle|connections|strands|crossword|sudoku)\b.*\b(hint|answer|clue)s?\b|\blottery (result|winning)|\bgold (rate|price) today\b/i;
// Words that are fine in capitals; anything else shouted in capitals is clickbait.
const CAPS_OK = new Set("RBI SEBI NSE BSE IPO GDP GST CPI WPI USA NATO OPEC BRICS ASEAN IMF FDI FPI NBFC HDFC ICICI TCS NASA NYSE FTSE NIFTY SENSEX AI EV CEO CFO COO CTO ECB FOMC BOJ PBOC LPR UAE USD INR EUR GBP JPY CNY ETF SBI LIC ONGC BHEL NTPC ISRO DRDO IIT IIM UPI EMI MSME NITI BJP INC NDA UPA AAP TMC POTUS".split(" "));
const SHOUT = /\b(shock(ing|er)?|you won'?t believe|goes viral|viral video|jaw-?dropping|explodes|slams|destroys|epic)\b/i;
export function clickbait(title) {
  const shouted = (String(title).match(/\b[A-Z]{4,}\b/g) || []).filter(w => !CAPS_OK.has(w));
  return shouted.length >= 2 || (shouted.length >= 1 && SHOUT.test(title));
}
// Tidy a headline: drop "Video |" labels, "By Reuters" tails, and mark titles Google cut off.
export function tidyTitle(t) {
  let s = String(t || "");
  // Some feeds send URL-style titles: "Nine+districts+get+new+police+chiefs".
  if (!/\s/.test(s) && /\+/.test(s)) s = s.replace(/\+/g, " ");
  s = s.replace(/^(video|watch|live|explained|opinion)\s*[|:]\s*/i, "").replace(/\s+By (Reuters|Bloomberg|AP|AFP|PTI|IANS)$/i, "").trim();
  if (/(\.\.\.|…)$/.test(s)) return s.replace(/\s*(\.\.\.|…)$/, "…");
  // Feeds cut long titles at about 100 characters, mid-word. End them at the last full word instead.
  if (s.length >= 98 && s.length <= 112 && /[a-z]$/i.test(s) && !/[.!?"')]$/.test(s)) s = s.replace(/\s+\S*$/, "").replace(/[,;:\-–]$/, "") + "…";
  return s;
}

// Google's editor-picked feeds: the day's biggest stories, not keyword matches.
export const TOPICS = ["TOP", "WORLD", "NATION", "BUSINESS", "TECHNOLOGY", "SCIENCE", "HEALTH"];
export function topicUrl(t) {
  const base = "hl=en-IN&gl=IN&ceid=IN:en";
  return t === "TOP" ? `https://news.google.com/rss?${base}` : `https://news.google.com/rss/headlines/section/topic/${t}?${base}`;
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
    title = tidyTitle(title);
    if (JUNK.test(title) || clickbait(title)) continue;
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
  // Google lists the most relevant stories first. A loosely matching newer story shouldn't push out the one the search was for.
  // Half the slots go to the most relevant stories, the rest to the newest, so a long window still shows today's news.
  const rel = Math.ceil(limit / 2), chosen = items.slice(0, rel);
  const rest = items.slice(rel).sort((a, b) => (b.time || 0) - (a.time || 0));
  chosen.push(...rest.slice(0, limit - chosen.length));
  return chosen.sort((a, b) => (b.time || 0) - (a.time || 0));
}

export function cleanQuery(q) {
  return String(q || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}
