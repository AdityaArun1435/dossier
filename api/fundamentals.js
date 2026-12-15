// GET /api/fundamentals?s=INFY.NS,TCS.NS
// Latest quarterly results from Yahoo Finance's public fundamentals timeseries (no key).
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const OK = /^[\^A-Za-z0-9.=\-&]{1,24}$/;
// Many non-US companies (ALS, SGS, Eurofins, Intertek) report half-yearly, so Yahoo has no quarters for them.
// We ask for quarters and full years, and fall back to the latest full year.
const BASE = ["TotalRevenue", "OperatingRevenue", "EBITDA", "NormalizedEBITDA", "EBIT", "OperatingIncome", "NetIncome", "GrossProfit", "NetIncomeCommonStockholders"];
const TYPES = [...BASE.map(b => "quarterly" + b), ...BASE.map(b => "annual" + b)];

export function shapeFund(sym, json) {
  const rows = (json && json.timeseries && json.timeseries.result) || [];
  const out = { symbol: sym };
  const per = { quarterly: {}, annual: {} };
  for (const r of rows) {
    const type = (r.meta && r.meta.type && r.meta.type[0]) || Object.keys(r).find(k => /^(quarterly|annual)/.test(k));
    if (!type) continue;
    const kind = type.startsWith("annual") ? "annual" : "quarterly";
    const vals = (r[type] || []).filter(Boolean);
    for (const v of vals) {
      const d = v.asOfDate; if (!d || !v.reportedValue) continue;
      (per[kind][d] = per[kind][d] || {})[type.replace(/^(quarterly|annual)/, "").replace(/^./, c => c.toLowerCase())] = v.reportedValue.raw;
      out.currency = v.currencyCode || out.currency;
    }
  }
  // Quarters if there are any recent ones (within ~8 months), else full years.
  const qd = Object.keys(per.quarterly).sort().reverse();
  const recentQ = qd.length && (Date.now() - Date.parse(qd[0])) / 864e5 < 240;
  const kind = recentQ ? "quarterly" : "annual";
  out.period = kind === "quarterly" ? "quarter" : "year";
  const book = per[kind];
  const dates = Object.keys(book).sort().reverse();
  out.history = dates.slice(0, 5).map(d => {
    const q = book[d];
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
  if (!out.history.length) out.error = "no data";
  return out;
}

async function one(sym) {
  const now = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?type=${TYPES.join(",")}&period1=${now - 86400 * 1900}&period2=${now}`;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal });
    if (!r.ok) return { symbol: sym, error: `upstream ${r.status}` };
    return shapeFund(sym, await r.json());
  } catch { return { symbol: sym, error: "fetch failed" }; } finally { clearTimeout(timer); }
}

export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "GET only" }); }
  const syms = [...new Set(String(req.query.s || "").split(",").map(s => s.trim()).filter(s => OK.test(s)))].slice(0, 12);
  if (!syms.length) return res.status(400).json({ error: "Add symbols as s=A,B" });
  const companies = await Promise.all(syms.map(one));
  res.setHeader("Cache-Control", companies.some(c => c.error) ? "no-store" : "public, s-maxage=21600, stale-while-revalidate=86400");
  res.status(200).json({ fetched: new Date().toISOString(), companies });
}
