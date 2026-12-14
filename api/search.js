// GET /api/search?q=eurofins
// Company finder for the rivals list: listed companies from Yahoo Finance's search (name, ticker, exchange),
// with each company's website from Clearbit's public autocomplete. Private companies come from Clearbit alone.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function getJSON(url, ms = 5000) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal }); return r.ok ? await r.json() : null; }
  catch { return null; } finally { clearTimeout(t); }
}
const key = s => String(s || "").toLowerCase().replace(/\b(ltd|limited|inc|plc|sa|ag|se|nv|corp|corporation|group|holdings|co)\b\.?/g, "").replace(/[^a-z0-9]/g, "");

export function merge(yahoo, clear) {
  const quotes = ((yahoo && yahoo.quotes) || []).filter(q => q.quoteType === "EQUITY" && q.symbol);
  const sites = (Array.isArray(clear) ? clear : []).filter(c => c.domain && c.name);
  const used = new Set(), out = [];
  quotes.forEach(q => {
    const name = q.longname || q.shortname || q.symbol;
    const k = key(name);
    // Same company in both lists: first word of the name matches the company name or the domain.
    const hit = sites.find(c => !used.has(c.domain) && (key(c.name) === k || k.startsWith(key(c.name)) || key(c.name).startsWith(k) || k.startsWith(c.domain.split(".")[0])));
    if (hit) used.add(hit.domain);
    // One line per company: the main listing wins over secondary listings of the same name.
    if (out.some(o => key(o.name) === k)) return;
    out.push({ name, symbol: q.symbol, exchange: q.exchDisp || q.exchange || "", site: hit ? hit.domain : "" });
  });
  sites.filter(c => !used.has(c.domain)).forEach(c => out.push({ name: c.name, symbol: "", exchange: "", site: c.domain }));
  return out.slice(0, 10);
}

export default async function handler(req, res) {
  const q = String(req.query.q || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60);
  if (q.length < 2) return res.status(400).json({ error: "Type at least two letters" });
  const [y, c] = await Promise.all([
    getJSON(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0`),
    getJSON(`https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(q)}`)
  ]);
  res.setHeader("Cache-Control", "public, s-maxage=86400");
  res.status(200).json({ results: merge(y, c) });
}
