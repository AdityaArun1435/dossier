// Competitor Watch: up to 20 named rivals, each with its website and stock ticker,
// with their news sorted into the things a senior executive tracks.
import { nameSearches, keep } from "./desks.js";

export const WATCH_MAX = 20;
const TICKER = /^[\^A-Za-z0-9.=\-&]{1,24}$/;

// Order matters: a headline goes into the first category it fits.
export const CATS = [
  { id: "deal", name: "Mergers & acquisitions", re: /\b(acquir\w*|acquisition|merger|merges?|merged|takeover|take-private|buyout|buy-out|stake in|divest\w*|offer for|bid for|to buy|agrees to buy|sale of|deal)\b/i },
  { id: "lead", name: "Leadership changes", re: /\b(appoint\w*|names\b.*\b(ceo|cfo|coo|cto|chief|president|chair\w*|head|director|officer|md)\b|named (as )?(new |interim )?(ceo|cfo|coo|cto|chief|president|chair\w*|head|managing director|md)|hires?|hired|joins .* as|steps? down|stepping down|resign\w*|retire\w*|succeed\w*|successor|promot\w*|new (ceo|cfo|coo|cto|chief|president|chair\w*|head|managing director)|to (lead|head)\b|exits?\b|takes .*\brole|expanded role|new role)\b/i },
  { id: "reg", name: "Regulation & risk", re: /\b(restricted list|blacklist|entity list|ban(s|ned)?|sanction\w*|biosecure|lawsuit|sued|court|probe|investigat\w*|fine[ds]?|penalt\w*|warning letter|recall\w*|regulator\w*|antitrust|competition authority|cma|ftc|sec charges)\b/i },
  { id: "ai", name: "AI, automation & technology", re: /\b(ai|a\.i\.|artificial intelligence|machine learning|automat\w*|robot\w*|digital\w*|software|platform|nvidia|generative|genai|lims|technolog\w*|innovat\w*|patent\w*|breakthrough|first-of-its-kind|world's first|world-first)\b/i },
  { id: "launch", name: "New products, services & marketing", re: /\b(launch\w*|introduc\w*|unveil\w*|rolls? out|new (service|services|lab|laboratory|facility|site|offering|product|test|assay|capabilit\w*|centre|center|hub)|opens?|opening|expand\w*|expansion|doubl\w*|capacity|new facility|partner\w*|collaborat\w*|alliance|agreement|contract|wins?|selected|campaign|brand\w*|certif\w*|accredit\w*|approv\w*|invest\w*)\b/i },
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


// Headlines as the reader should see them: no publisher tail, no ticker codes.
// Publishers' section labels in front of a headline: "Review | ...", "Analysis: ...".
export const LABEL = /^(?:reviews?|analysis|perspective|opinion|commentary|editorial|column|essay|interview|explainer|explained|exclusive|breaking|insight|factbox|first look|first take|video|watch|live|podcast|photos?|in pics|(?:book|movie|film|tv|album|theater|theatre|restaurant|game|product) review)\s*[|:–-]\s+/i;
// A real headline: at least three words and 15 characters once labels are gone.
export const headlineOk = t => { const s = String(t || "").replace(LABEL, "").trim(); return s.length >= 15 && s.split(/\s+/).length >= 3; };
export function cleanTitle(t) {
  const s = String(t || "").replace(LABEL, "");
  // A trailing " - Mint" or " | Business Standard" is the publisher's name. Only drop it when what's left is still
  // a headline and the tail looks like a name, so "Review | 'Wicked' is a dazzling finale" is never cut to "Review".
  const m = s.match(/^(.*\S)\s+[-|–]\s+([^-|–]{2,40})$/);
  const tailIsName = m && !/["“”‘’']/.test(m[2]) && m[2].trim().split(/\s+/).length <= 5 && headlineOk(m[1]) && m[1].length > m[2].length;
  return (tailIsName ? m[1] : s)
    .replace(/\s*\((NYSE|NASDAQ|LSE|ENXTPA|EPA|SWX|SIX|HKEX|ASX|NSE|BSE|NSEI|BOM|XETRA|TSE)\s*:\s*[A-Z0-9.]+\)/gi, "")
    .replace(/\s*\([A-Z0-9]{1,6}\.[A-Z]{1,3}\)/g, "")
    .replace(/\s{2,}/g, " ").trim();
}

// Words that tie a story to the reader's own line of work.
const FIELDS = [
  [/test|lab|inspect|certif|analyt|tic\b/, ["laboratory", "laboratories", "lab", "labs", "testing", "test", "analytical", "bioanalysis", "bioanalytical", "inspection", "certification", "accreditation", "food safety", "environmental", "pharma", "pharmaceutical", "clinical", "cro", "cdmo", "assay", "microbiology", "quality control", "biopharma", "dmpk", "toxicology", "sterility", "mining", "geochemistry", "minerals"]],
  [/pharma|bio|drug|life science/, ["clinical", "trial", "fda", "drug", "biologics", "cdmo", "cro", "manufacturing", "api"]],
  [/it services|software|tech|digital/, ["ai", "cloud", "deal", "contract", "outsourcing", "gcc", "digital"]],
  [/auto|manufactur|industrial/, ["plant", "capacity", "ev", "supply chain", "automation", "factory"]]
];
export function fieldWords(p) {
  const base = [p.industry, ...(p.sector_keywords || []), p.company].join(" ").toLowerCase();
  const w = new Set(base.split(/[^a-z]+/).filter(x => x.length >= 4 && !/^(limited|services|group|company|global)$/.test(x)));
  FIELDS.forEach(([re, words]) => { if (re.test(base)) words.forEach(x => w.add(x)); });
  return [...w];
}
const WEIGHT = { deal: 5, lead: 4, reg: 4, ai: 3, launch: 3, market: 2, other: 0 };
// How much this story matters to the reader, and in a few words, why.
export function rate(title, cat, field, own = []) {
  // The rival's own name doesn't count as a link to the reader's field ("Vimta Labs" is not news about labs).
  let t = String(title || "").toLowerCase();
  own.forEach(n => { t = t.split(String(n).toLowerCase()).join(" "); });
  const hit = field.find(w => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(t));
  const money = /[$€£₹]\s?[\d.,]+\s?(bn|billion|m|million|cr|crore)?|\b\d+(\.\d+)?\s?(billion|million|crore)\b/i.test(title);
  const score = (WEIGHT[cat] || 0) + (hit ? 3 : 0) + (money ? 1 : 0);
  const label = { deal: "Deal", lead: "Leadership", reg: "Regulation", ai: "AI & tech", launch: "Launch", market: "Results", other: "News" }[cat] || "News";
  return { score, why: hit ? `${label} · ${hit}` : label, field: !!hit };
}
