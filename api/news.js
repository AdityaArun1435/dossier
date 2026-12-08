// GET /api/news?q=...&q=...&days=1&n=8
// Fetches Google News RSS for up to 8 queries in parallel and returns clean JSON.
import { googleNewsUrl, parseRss, cleanQuery } from "../lib/rss.js";

const UA = "Mozilla/5.0 (compatible; DossierBrief/1.0)";

async function fetchOne(q, days, n, all, own) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(googleNewsUrl(q, days), { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (!r.ok) return { q, items: [], error: `upstream ${r.status}` };
    return { q, items: parseRss(await r.text(), n, { trustedOnly: !all, own }) };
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
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 1, 1), 30);
  const n = Math.min(Math.max(parseInt(req.query.n, 10) || 8, 1), 20);
  const all = req.query.all === "1";
  const own = String(req.query.own || "").toLowerCase().split(",").map(w => w.replace(/[^a-z0-9]/g, "")).filter(w => w.length >= 3).slice(0, 12);
  const results = await Promise.all(qs.map(q => fetchOne(q, days, n, all, own)));
  res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=3600");
  res.status(200).json({ fetched: new Date().toISOString(), days, results });
}
