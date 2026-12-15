// GET /api/news?q=...&q=...&days=1&n=8
// Fetches Google News RSS for up to 8 queries in parallel and returns clean JSON.
import { googleNewsUrl, parseRss, cleanQuery, TOPICS, topicUrl } from "../lib/rss.js";

const UA = "Mozilla/5.0 (compatible; DossierBrief/1.0)";

const wait = ms => new Promise(r => setTimeout(r, ms));
// One retry on a throttle or timeout: Google News answers 429/503 when many searches land at once.
async function fetchOne(q, days, n, all, own) {
  const first = await fetchTry(q, days, n, all, own);
  if (!first.error) return first;
  await wait(400 + Math.random() * 600);
  return fetchTry(q, days, n, all, own);
}
async function fetchTry(q, days, n, all, own) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    // "topic:WORLD" reads Google's editor-picked World feed instead of a keyword search.
    const topic = (q.match(/^topic:([A-Z]+)$/) || [])[1];
    const url = topic && TOPICS.includes(topic) ? topicUrl(topic) : googleNewsUrl(q, days);
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (!r.ok) return { q, items: [], error: `upstream ${r.status}` };
    // Google sometimes ignores "when:" on grouped searches and returns years-old stories; enforce the window here.
    const xml = await r.text();
    // Google sometimes answers with a consent or captcha page: treat that as a failure so it isn't cached.
    if (!/<rss|<feed|<channel/i.test(xml.slice(0, 2000))) return { q, items: [], error: "not a feed" };
    return { q, items: parseRss(xml, n, { trustedOnly: !all, own, since: Date.now() - (days + 1) * 864e5 }) };
  } catch (e) {
    return { q, items: [], error: e.name === "AbortError" ? "timeout" : "fetch failed" };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "GET only" }); }
  const raw = [].concat(req.query.q || []);
  const qs = [...new Set(raw.map(cleanQuery).filter(Boolean))].slice(0, 8);
  if (!qs.length) return res.status(400).json({ error: "Add at least one q parameter" });
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 1, 1), 90);
  const n = Math.min(Math.max(parseInt(req.query.n, 10) || 8, 1), 20);
  const all = req.query.all === "1";
  const own = String(req.query.own || "").toLowerCase().split(",").map(w => w.replace(/[^a-z0-9]/g, "")).filter(w => w.length >= 3).slice(0, 12);
  // Stagger the searches slightly instead of hitting Google with all of them in the same instant.
  const results = await Promise.all(qs.map((q, i) => wait(i * 120).then(() => fetchOne(q, days, n, all, own))));
  // Never let the edge keep a failed search: the next reader would get the same empty result for 15 minutes.
  res.setHeader("Cache-Control", results.some(r => r.error) ? "no-store" : "public, s-maxage=600, stale-while-revalidate=300");
  res.status(200).json({ fetched: new Date().toISOString(), days, results });
}
