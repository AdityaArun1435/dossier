// GET /api/fundamentals?s=INFY.NS,TCS.NS
// Latest quarterly results from Yahoo Finance's public fundamentals timeseries (no key).
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const OK = /^[\^A-Za-z0-9.=\-&]{1,24}$/;
const TYPES = ["quarterlyTotalRevenue", "quarterlyOperatingRevenue", "quarterlyEBITDA", "quarterlyNormalizedEBITDA", "quarterlyEBIT",
  "quarterlyOperatingIncome", "quarterlyNetIncome", "quarterlyGrossProfit", "quarterlyNetIncomeCommonStockholders"];

export function shapeFund(sym, json) {
  const rows = (json && json.timeseries && json.timeseries.result) || [];
  const out = { symbol: sym, quarters: {} };
  for (const r of rows) {
    const type = (r.meta && r.meta.type && r.meta.type[0]) || Object.keys(r).find(k => k.startsWith("quarterly"));
    const vals = (r[type] || []).filter(Boolean);
    for (const v of vals) {
      const d = v.asOfDate; if (!d || !v.reportedValue) continue;
      (out.quarters[d] = out.quarters[d] || {})[type.replace("quarterly", "").replace(/^./, c => c.toLowerCase())] = v.reportedValue.raw;
      out.currency = v.currencyCode || out.currency;
    }
  }
  const dates = Object.keys(out.quarters).sort().reverse();
  out.history = dates.slice(0, 5).map(d => {
    const q = out.quarters[d];
    return {
      date: d,
      revenue: q.totalRevenue ?? q.operatingRevenue ?? null,
      ebitda: q.eBITDA ?? q.normalizedEBITDA ?? null,
      ebit: q.eBIT ?? null,
      operatingIncome: q.operatingIncome ?? null,
      netIncome: q.netIncome ?? q.netIncomeCommonStockholders ?? null,
      grossProfit: q.grossProfit ?? null
    };
  });
  delete out.quarters;
  if (!out.history.length) out.error = "no data";
  return out;
}

async function one(sym) {
  const now = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?type=${TYPES.join(",")}&period1=${now - 86400 * 600}&period2=${now}`;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal });
    if (!r.ok) return { symbol: sym, error: `upstream ${r.status}` };
    return shapeFund(sym, await r.json());
  } catch { return { symbol: sym, error: "fetch failed" }; } finally { clearTimeout(timer); }
}

async function raw(sym) {
  const now = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?type=${TYPES.join(",")}&period1=${now - 86400 * 600}&period2=${now}`;
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  const j = await r.json();
  return (j.timeseries.result || []).map(x => ({ meta: x.meta, keys: Object.keys(x), n: (x[x.meta.type[0]] || []).length }));
}

export default async function handler(req, res) {
  if (req.query.debug) return res.status(200).json(await raw(String(req.query.s)).catch(e => ({ e: String(e) })));
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "GET only" }); }
  const syms = [...new Set(String(req.query.s || "").split(",").map(s => s.trim()).filter(s => OK.test(s)))].slice(0, 12);
  if (!syms.length) return res.status(400).json({ error: "Add symbols as s=A,B" });
  const companies = await Promise.all(syms.map(one));
  res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
  res.status(200).json({ fetched: new Date().toISOString(), companies });
}
