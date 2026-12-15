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

// Detail view for one symbol: closes over a range, with the period's high and low and when they happened.
const RANGES = { "1d": "5m", "5d": "15m", "1mo": "1d", "6mo": "1d", "1y": "1d", "5y": "1wk" };
export function shapeHistory(sym, range, json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r || !r.meta) return { symbol: sym, error: "no data" };
  const m = r.meta, ts = r.timestamp || [];
  const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
  const pts = ts.map((t, i) => [t * 1000, q.close ? q.close[i] : null, q.high ? q.high[i] : null, q.low ? q.low[i] : null]).filter(p => p[1] != null);
  if (!pts.length) return { symbol: sym, error: "no data" };
  let hi = null, lo = null;
  pts.forEach(([t, c, h, l]) => {
    const H = h ?? c, L = l ?? c;
    if (!hi || H > hi.v) hi = { v: H, t };
    if (!lo || L < lo.v) lo = { v: L, t };
  });
  // One day is measured from yesterday's close, like every stock app; longer ranges from the first point.
  const first = range === "1d" ? (m.chartPreviousClose ?? m.previousClose ?? pts[0][1]) : pts[0][1];
  const price = m.regularMarketPrice ?? pts[pts.length - 1][1];
  return {
    symbol: sym, range, name: m.longName || m.shortName || sym, currency: m.currency || "", exchange: m.fullExchangeName || m.exchangeName || "",
    price, time: m.regularMarketTime ? m.regularMarketTime * 1000 : null,
    dayHigh: m.regularMarketDayHigh ?? null, dayLow: m.regularMarketDayLow ?? null,
    yearHigh: m.fiftyTwoWeekHigh ?? null, yearLow: m.fiftyTwoWeekLow ?? null,
    high: hi, low: lo, base: first, change: first ? (price / first - 1) * 100 : null,
    points: pts.map(p => [p[0], p[1]])
  };
}
async function history(sym, range) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${RANGES[range]}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal });
    if (!r.ok) return { symbol: sym, error: `upstream ${r.status}` };
    return shapeHistory(sym, range, await r.json());
  } catch { return { symbol: sym, error: "fetch failed" }; } finally { clearTimeout(timer); }
}

export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "GET only" }); }
  if (req.query.range) {
    const sym = String(req.query.s || "").trim(), range = String(req.query.range);
    if (!OK.test(sym) || !Object.hasOwn(RANGES, range)) return res.status(400).json({ error: "Use s=SYMBOL&range=1d|5d|1mo|6mo|1y|5y" });
    const h = await history(sym, range);
    // A failed lookup is never kept at the edge, so the next reader asks again.
    res.setHeader("Cache-Control", h.error ? "no-store" : `public, s-maxage=${/d$/.test(range) ? 60 : 600}, stale-while-revalidate=1800`);
    return res.status(200).json(h);
  }
  const syms = [...new Set(String(req.query.s || "").split(",").map(s => s.trim()).filter(s => OK.test(s)))].slice(0, 16);
  if (!syms.length) return res.status(400).json({ error: "Add symbols as s=A,B" });
  const quotes = await Promise.all(syms.map(one));
  res.setHeader("Cache-Control", quotes.some(q => q.error) ? "no-store" : "public, s-maxage=300, stale-while-revalidate=900");
  res.status(200).json({ fetched: new Date().toISOString(), quotes });
}
