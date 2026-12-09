// Competitor Watch: up to 20 named rivals, each with its website and stock ticker,
// with their news sorted into the things a senior executive tracks.
import { nameSearches, keep } from "./desks.js";

export const WATCH_MAX = 20;
const TICKER = /^[\^A-Za-z0-9.=\-&]{1,24}$/;

// Order matters: a headline goes into the first category it fits.
export const CATS = [
  { id: "deal", name: "Mergers & acquisitions", re: /\b(acquir\w*|acquisition|merger|merges?|merged|takeover|take-private|buyout|buy-out|stake in|divest\w*|offer for|bid for|to buy|agrees to buy|sale of)\b/i },
  { id: "lead", name: "Leadership changes", re: /\b(appoint\w*|names|named|hires?|hired|ceo|cfo|coo|cto|chief \w+ officer|president|chair(man|woman|person)?|managing director|steps? down|resign\w*|retire\w*|succeed\w*|successor|joins as|leadership)\b/i },
  { id: "ai", name: "AI, automation & technology", re: /\b(ai|a\.i\.|artificial intelligence|machine learning|automat\w*|robot\w*|digital\w*|software|platform|nvidia|generative|genai|lims|technolog\w*|innovat\w*|patent\w*|breakthrough|first-of-its-kind|world's first|world-first)\b/i },
  { id: "launch", name: "New products, services & marketing", re: /\b(launch\w*|introduc\w*|unveil\w*|rolls? out|new (service|services|lab|laboratory|facility|site|offering|product|test|assay|capabilit\w*|centre|center|hub)|opens?|opening|expands?|expansion|partner\w*|collaborat\w*|alliance|agreement|contract|wins?|selected|campaign|brand\w*|certif\w*|accredit\w*|approv\w*|invest\w*)\b/i },
  { id: "market", name: "Results & share market", re: /\b(shares?|stock|price target|target price|rating|upgrade\w*|downgrade\w*|overweight|underweight|outperform|underperform|buy rating|results?|earnings|revenue|profit|ebitda|margin|guidance|outlook|dividend|buyback|repurchase\w*|convertible|notes offering|ipo|record high|quarter|q[1-4]|fy\d\d|h[12] |half-year|half year)\b/i }
];
export const OTHER = { id: "other", name: "Other news" };

export function classify(title) {
  const t = String(title || "");
  const c = CATS.find(c => c.re.test(t));
  return c ? c.id : OTHER.id;
}

// "Thermo Fisher Scientific / PPD" -> ["Thermo Fisher Scientific", "PPD"]
export const names = entry => String(entry && entry.name || entry || "").split("/").map(s => s.trim()).filter(Boolean).slice(0, 2);

const domain = s => String(s || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
const okDomain = d => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d);

// One rival per line: "Name | website | ticker". Website and ticker are optional.
export function parseWatch(text) {
  const out = [], seen = new Set();
  const lines = String(text || "").split(/\r?\n|;/);
  // When the list uses the "Name | site | ticker" format, ignore any other lines (an AI's intro or sources).
  const piped = lines.some(l => l.includes("|"));
  lines.forEach(line => {
    if (piped && !line.includes("|") && (/[:?!]|https?:|^\s*(here|sources?|note)\b/i.test(line) || line.trim().split(/\s+/).length > 5)) return;
    const raw = line.replace(/^[\s\-*•\d.)]+/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
    if (!raw) return;
    const parts = raw.split("|").map(s => s.trim());
    const name = (parts[0] || "").replace(/[*_`]/g, "").slice(0, 80);
    if (name.length < 2) return;
    const site = domain(parts[1]);
    const ticker = (parts[2] || "").replace(/\s/g, "").toUpperCase();
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, site: okDomain(site) ? site : "", ticker: TICKER.test(ticker) && /[A-Z]/.test(ticker) ? ticker : "" });
  });
  return out.slice(0, WATCH_MAX);
}

export const watchText = list => (list || []).map(w => {
  const line = [w.name, w.site || "", w.ticker || ""].join(" | ").replace(/( \| )+$/, "");
  return line.includes("|") ? line : `${line} |`;
}).join("\n");

// Words that make a rival's own site count as an official source: "criver" from criver.com.
export function ownWords(list) {
  const w = new Set();
  (list || []).forEach(c => {
    if (c.site) w.add(c.site.split(".")[0]);
    names(c).forEach(n => { const o = n.toLowerCase().replace(/\b(ltd|limited|pvt|private|inc|corp|corporation|india|the|and|group|global)\b/g, "").replace(/[^a-z0-9]/g, ""); if (o.length >= 3) w.add(o); });
  });
  return [...w];
}

// Searches for one rival: its name (in corporate form if it is short), plus a targeted search
// so the month's deals, hires and launches are not crowded out by stock-page noise.
export function watchSearches(c, p) {
  const [main, alias] = names(c);
  const qs = [...nameSearches(main, p), `"${main}" acquires OR acquisition OR appoints OR CEO OR launches OR AI OR results`];
  if (alias) qs.push(`"${alias}"`);
  return [...new Set(qs)];
}

// Does this headline belong to this rival?
export function belongs(title, c, g = {}) {
  return names(c).some(n => keep("name", title, n, g.ctx, g));
}

// Share move over the window, from the quotes API's daily closes.
export function move(q, days) {
  if (!q || q.price == null || !q.spark || q.spark.length < 2) return null;
  const s = q.spark;
  const base = days <= 7 ? s.at(Math.max(-6, -s.length)) : s[0];
  return base ? (q.price / base - 1) * 100 : null;
}

// One-tap link that loads a list onto someone's phone: #watchset=<lines>&own=<ticker>
export function importLink(origin, list, ownTicker) {
  const q = new URLSearchParams({ watchset: watchText(list) });
  if (ownTicker) q.set("own", ownTicker);
  return `${origin}/#${q.toString()}`;
}
export function readImport(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h.startsWith("watchset=")) return null;
  const q = new URLSearchParams(h);
  const list = parseWatch(q.get("watchset"));
  const own = (q.get("own") || "").trim().toUpperCase();
  return list.length ? { list, own: TICKER.test(own) ? own : "" } : null;
}

