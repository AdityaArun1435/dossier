// GET /api/quotes?s=^NSEI,INR=X,TCS.NS
// Reads Yahoo Finance's public chart endpoint (no key) for up to 16 symbols.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const OK = /^[\^A-Za-z0-9.=\-&]{1,24}$/;

export function shape(sym, json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r || !r.meta) return { symbol: sym, error: "no data" };
  const m = r.meta;
  const closes = ((r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || []).filter(v => v != null);
  const price = m.regularMarketPrice ?? closes[closes.length - 1];
  const prev = closes.length > 1 ? closes[closes.length - 2] : (m.chartPreviousClose ?? m.previousClose);
  if (price == null) return { symbol: sym, error: "no price" };
  const change = prev ? price - prev : null;
  return {
    symbol: sym,
    name: m.shortName || m.longName || sym,
    price, prev: prev ?? null, change,
    pct: prev ? (change / prev) * 100 : null,
    currency: m.currency || "",
    time: m.regularMarketTime ? m.regularMarketTime * 1000 : null,
    spark: closes.slice(-30)
  };
}

async function one(sym) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=1d`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal });
    if (!r.ok) return { symbol: sym, error: `upstream ${r.status}` };
    return shape(sym, await r.json());
  } catch (e) {
    return { symbol: sym, error: "fetch failed" };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "GET only" }); }
  const syms = [...new Set(String(req.query.s || "").split(",").map(s => s.trim()).filter(s => OK.test(s)))].slice(0, 16);
  if (!syms.length) return res.status(400).json({ error: "Add symbols as s=A,B" });
  const quotes = await Promise.all(syms.map(one));
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=900");
  res.status(200).json({ fetched: new Date().toISOString(), quotes });
}
