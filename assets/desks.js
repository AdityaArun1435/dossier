// The desks and the news searches behind each one, built from the reader's profile.
import { fieldWords } from "./watch.js";
import { bets } from "./bets.js";

const or = arr => arr.filter(Boolean).map(s => (/\s/.test(s) ? `"${s}"` : s)).join(" OR ");

export const DESKS = [
  { id: "rivals", name: "Rivals", kicker: "Competitor Watch", blurb: "Deals, leaders, launches, AI and share moves of the companies you compete with." },
  { id: "people", name: "People & Moves", kicker: "Leadership", blurb: "The people you follow, and leadership changes across your industry." },
  { id: "industry", name: "Your Industry", kicker: "Sector", blurb: "Sector news, deals and funding, and the rules that change your market." },
  { id: "economy", name: "Economy & Markets", kicker: "Macro", blurb: "India's economy and policy, global rates, trade and geopolitics." },
  { id: "tech", name: "Tech & AI", kicker: "Technology", blurb: "AI and technology shifts in your industry." },
  { id: "city", name: "Your City", kicker: "Local", blurb: "Business, investment and infrastructure near you." }
];
// Every story has one home. When two desks find the same story, the earlier desk here keeps it.
export const PRIORITY = ["rivals", "people", "industry", "economy", "tech", "city"];
// Desks from older versions, and where they live now.
export const LEGACY = { company: "rivals", moves: "people", india: "economy", world: "economy" };

// "Ravi Kumar (Acme Ltd)" -> { name: "Ravi Kumar", org: "Acme Ltd" }
export function person(entry) {
  const m = String(entry || "").match(/^\s*([^()]+?)\s*(?:\(([^()]*)\))?\s*$/);
  return m ? { name: m[1].trim(), org: (m[2] || "").trim() } : { name: String(entry || "").trim(), org: "" };
}

// Short or acronym names ("SGS", "ABB", "L&T") match unrelated stories, so they get industry context.
// Company names that are also ordinary words ("Element", "Curia", "Pace") need the same care as acronyms.
const COMMON = new Set(["element", "curia", "pace", "apex", "summit", "vertex", "matrix", "unity", "alpha", "focus", "prime", "nova", "core", "atlas", "eagle", "pioneer", "phoenix", "orbit", "spark", "sterling"]);
export function ambiguous(name) {
  const n = String(name || "").replace(/\b(ltd|limited|pvt|private|inc|corp|corporation|india)\b\.?/gi, "").trim();
  return !/\s/.test(n) && (n.length <= 5 || /^[A-Z&.]+$/.test(n) || COMMON.has(n.toLowerCase()));
}
function context(p) {
  const k = (p.sector_keywords && p.sector_keywords[0]) || p.industry || "";
  return k.split(/\s+/).slice(0, 2).join(" ");
}
export function nameQuery(name, p) {
  return ambiguous(name) && context(p) ? `"${name}" ${context(p)}` : `"${name}"`;
}
// Ambiguous names ("ALS", "SGS") are also searched by their corporate forms ("ALS Limited", "SGS SA").
export function nameSearches(name, p) {
  const n = String(name || "").trim();
  if (!n) return [];
  if (!ambiguous(n)) return [`"${n}"`];
  const forms = ["Limited", "Ltd", "Group", "Global", "SA", "plc"].map(x => `"${n} ${x}"`).join(" OR ");
  return [forms, nameQuery(n, p)];
}
// Words that tell us a headline is about this reader's line of business.
// What a reader's business is, so off-topic stories (sport, films, medicine) can be filtered unless that IS their business.
export function guard(p) {
  const biz = [p.industry, ...(p.sector_keywords || []), p.company, p.company_full].join(" ").toLowerCase();
  return {
    ctx: ctxWords(p),
    clash: (p.name_clashes || []).map(x => String(x).toLowerCase().trim()).filter(x => x.length >= 3),
    full: p.company_full || "",
    allow: {
      med: /pharma|health|hospital|medic|bio|clinic|diagnos|life ?science|drug|therap|neuro|patient/.test(biz),
      sport: /sport|gaming|fitness|league|stadium|broadcast/.test(biz),
      ent: /media|entertainment|film|music|broadcast|ott|studio|streaming/.test(biz)
    }
  };
}
export function ctxWords(p) {
  return [...(p.sector_keywords || []), p.industry || ""].join(" ").toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4);
}

// Words that tie a headline to the reader's line of work. Broad words ("test", "drug", "plant") are left out:
// they match too much that isn't about the industry.
const BROAD = new Set(["test", "mining", "minerals", "environmental", "manufacturing", "api", "drug", "trial", "ai", "cloud", "deal", "contract", "digital", "plant", "capacity", "ev", "supply chain", "automation", "factory", "clinical", "pharma", "pharmaceutical", "services", "india"]);
export function industryWords(p) {
  return fieldWords(p).filter(w => w.length >= 3 && !BROAD.has(w));
}
export function fieldHit(title, words) {
  const t = String(title || "").toLowerCase();
  return words.find(w => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(t)) || null;
}
// Search phrases for a field: the reader's own words, plus the terms the trade press uses.
const FIELD_QUERIES = [
  [/test|lab|inspect|certif|analyt|tic\b/, ['"testing, inspection and certification"', '"inspection and certification" OR "TIC industry" OR "testing and certification"', '"testing laboratory" OR "testing lab"', '"contract research organisation" OR "contract research organization" OR "contract research"', 'accreditation laboratory OR ISO 17025', '"food safety testing" OR "pharmaceutical testing" OR "environmental testing"']],
  [/pharma|bio|drug|life science/, ['CDMO OR CRO pharma', '"drug regulator" OR USFDA OR CDSCO OR EMA']]
];
export function industryQueries(p) {
  const base = [p.industry, ...(p.sector_keywords || [])].join(" ").toLowerCase();
  const own = [p.industry, ...(p.sector_keywords || []).slice(0, 3)].filter(Boolean).map(x => `"${x}"`);
  const extra = FIELD_QUERIES.filter(([re]) => re.test(base)).flatMap(([, q]) => q);
  const seen = new Set();
  return [...own, ...extra].filter(q => { const k = q.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
}

// Names the desks search for. The live list is data/newsroom.json, re-checked every week; these are the fallback.
export const NEWSROOM = { india_pm: "Modi", india_policymakers: ["Sitharaman", "Piyush Goyal", "Jaishankar", "RBI Governor", "SEBI chief"],
  india_business_leaders: ["Mukesh Ambani", "Gautam Adani", "N Chandrasekaran", "Nandan Nilekani"], world_leaders: ["Trump", "Xi Jinping", "Putin"],
  global_ceos: ["Sam Altman", "Elon Musk", "Jensen Huang", "Satya Nadella", "Sundar Pichai"], ai_names: ["OpenAI", "ChatGPT", "Anthropic", "Claude", "Gemini", "DeepSeek"] };
const anyOf = a => (a || []).map(n => (/\s/.test(n) ? `"${n}"` : n)).join(" OR ");

// What the reader is working on now: each project gets its own section in Your Industry,
// searched by its own words and the companies they're up against on it.
export function betSearches(p) {
  const g = guard(p);
  return bets(p).flatMap(b => {
    const words = b.words.slice(0, 4), rivals = b.rivals.slice(0, 6);
    return [
      words.length && { q: or(words), days: 14, label: b.name, must: "topic", ...g },
      rivals.length && { q: `(${rivals.map(n => `"${n}"`).join(" OR ")})${words.length ? "" : ` ${context(p)}`}`, days: 21, label: b.name, must: "topic", ...g }
    ].filter(Boolean);
  });
}
const betRivals = p => bets(p).flatMap(b => b.rivals);

// Each search: { q, days, label, person? }
export function searches(id, p) {
  if (/^(region-|deals$|expansion$|talent$)/.test(id)) return toolSearches(id, p);
  id = LEGACY[id] || id;
  const ind = p.industry || "business";
  const country = p.country || "India";
  const i = `"${ind}"`;
  const N = { ...NEWSROOM, ...(p.newsroom || {}) };
  switch (id) {
    case "rivals":
      return []; // Rivals are searched by Competitor Watch.
    case "people": {
      // Everyone who matters, found automatically: no list for the reader to keep.
      const g = guard(p), words = industryWords(p), iq = industryQueries(p).slice(0, 3);
      const LEADQ = '(appoints OR appointed OR names OR "new CEO" OR "steps down" OR resigns OR "chief executive" OR "managing director")';
      const rivals = [...new Set([...(p.watch || []).map(c => String(c.name || "").split("/")[0].trim()), ...(p.competitors || []), ...betRivals(p)].filter(Boolean))];
      const chunk = (a, n) => a.reduce((o, x, i) => (i % n ? o[o.length - 1].push(x) : o.push([x]), o), []);
      return [
        { q: `${N.india_pm} (visit OR summit OR bilateral OR talks OR deal OR agreement OR meets)`, days: 3, label: "The Prime Minister & India's diplomacy", must: "topic" },
        { q: anyOf(N.india_policymakers), days: 3, label: "India's policymakers", must: "topic" },
        { q: `(${anyOf(N.india_business_leaders)}) -cricket`, days: 3, label: "India's business leaders", must: "topic" },
        { q: anyOf(N.global_ceos), days: 3, label: "Global CEOs", must: "topic" },
        { q: `(${anyOf(N.world_leaders)}) (summit OR talks OR visit OR deal OR meets)`, days: 2, label: "World leaders", must: "topic" },
        ...iq.map(q => ({ q: `(${q}) ${LEADQ}`, days: 30, label: "Leadership moves in your industry", must: "fieldlead", ...g, field: words })),
        ...chunk(rivals, 6).map(c => ({ q: `(${c.map(n => `"${n}"`).join(" OR ")}) ${LEADQ}`, days: 60, label: "At your rivals", must: "anylead", names: c, ...g })),
        { q: `${country} (appoints OR appointed) (CEO OR "managing director" OR CFO OR chairman)`, days: 7, label: `Top appointments in ${country}`, must: "lead" }];
    }
    case "industry": {
      // When we know what the reader's company actually does, each line of business gets its own section.
      if (p.lines && p.lines.length) {
        const g = guard(p), any = `(${p.lines.slice(0, 2).map(l => `(${l.q})`).join(" OR ")})`;
        return [...betSearches(p), ...p.lines.map(l => ({ q: l.q, days: 10, label: l.label, must: "topic", ...g })),
          { q: `${any} India`, days: 10, label: `In ${country}`, must: "topic", ...g },
          { q: `${any} (acquires OR acquisition OR merger OR stake)`, days: 21, label: "Deals in your lines", must: "deal", ...g },
          { q: `${any} (USFDA OR CDSCO OR FSSAI OR regulator OR "warning letter" OR accreditation OR guidelines)`, days: 21, label: "Rules & regulation", must: "topic", ...g }];
      }
      // Global by default: the reader's rivals and customers are worldwide. One search is kept local.
      const words = industryWords(p), g = { ...guard(p), field: words };
      const qs = industryQueries(p), any = `(${qs.slice(0, 4).join(" OR ")})`;
      return [
        ...betSearches(p),
        ...qs.slice(0, 6).map(q => ({ q, days: 10, label: "Sector news", must: "field", ...g })),
        { q: `(${or([ind, ...(p.sector_keywords || []).slice(0, 2)])}) ${country}`, days: 10, label: `In ${country}`, must: "field", ...g },
        { q: `${any} (acquires OR acquisition OR merger)`, days: 21, label: "Deals & funding", must: "deal", ...g },
        { q: `${any} (raises OR funding OR IPO OR stake)`, days: 21, label: "Deals & funding", must: "fund", ...g },
        { q: `${any} (regulation OR regulator OR guidelines OR standards OR accreditation)`, days: 14, label: "Rules & regulation", must: "field", ...g }];
    }
    case "top":
      // Google's editors' picks: the day's biggest stories in India, business, the world and tech.
      return ["TOP", "NATION", "BUSINESS", "WORLD", "TECHNOLOGY"].map(t => ({ q: `topic:${t}`, days: 1, label: "Top stories", must: "topic" }));
    case "economy":
      return [{ q: "topic:NATION", days: 1, label: "Top stories in India", must: "topic" },
        { q: `${N.india_pm} (visit OR summit OR bilateral OR talks OR deal OR agreement OR meets)`, days: 3, label: "The Prime Minister & diplomacy", must: "topic" },
        { q: "topic:BUSINESS", days: 1, label: "Business headlines", must: "topic" },
        { q: `RBI OR "Indian economy" OR GST OR SEBI OR "Union Budget"`, days: 2, label: `${country} economy & policy` },
        { q: `India government policy business`, days: 2, label: "Government" },
        { q: `"Federal Reserve" OR "global economy" OR tariffs OR "oil prices"`, days: 2, label: "Global economy" },
        { q: "topic:WORLD", days: 1, label: "World headlines", must: "topic" },
        { q: `geopolitics OR war OR sanctions OR summit`, days: 1, label: "Geopolitics" },
        ...p.regions.filter(r => !/^india$/i.test(r)).slice(0, 2).map(r => ({ q: `${r} economy business`, days: 3, label: r }))];
    case "tech":
      // Named AI companies, plus any "new AI model" story, so a company nobody has heard of yet still shows up.
      return [{ q: `${anyOf(N.ai_names)} OR ("AI model" (launch OR launches OR release OR releases OR unveils))`, days: 3, label: "AI launches & models", must: "topic" },
        { q: "topic:TECHNOLOGY", days: 1, label: "Big in tech", must: "topic" },
        { q: `"artificial intelligence" ${ind}`, days: 7, label: `AI in ${ind}` },
        { q: `automation OR robotics OR digital ${ind}`, days: 7, label: "Automation & digital" }];
    case "city":
      return [{ q: `${p.city} business OR investment OR infrastructure`, days: 4, label: `${p.city} business` },
        { q: `${p.city} metro OR airport OR port OR "industrial park"`, days: 7, label: "Infrastructure" }];
    default:
      return [];
  }
}

// Hidden desks behind the tools pages.
export const REGIONS = [
  { id: "india", name: "India & South Asia", q: ["India economy", "India business"], mk: [["^NSEI", "Nifty 50"], ["^BSESN", "Sensex"], ["INR=X", "USD / INR"]] },
  { id: "na", name: "North America", q: ["US economy", "US business", "India US trade"], mk: [["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^TNX", "US 10-yr yield"]] },
  { id: "eu", name: "Europe & CIS", q: ["Europe economy", "UK economy", "India EU trade"], mk: [["^STOXX50E", "Euro Stoxx 50"], ["^FTSE", "FTSE 100"], ["EURUSD=X", "EUR / USD"]] },
  { id: "mea", name: "Middle East & Africa", q: ["Middle East economy", "UAE Saudi business", "Africa economy"], mk: [["BZ=F", "Brent crude"], ["AED=X", "USD / AED"], ["GC=F", "Gold"]] },
  { id: "nasia", name: "China & North Asia", q: ["China economy", "Japan economy", "Korea economy"], mk: [["^N225", "Nikkei 225"], ["^HSI", "Hang Seng"], ["CNY=X", "USD / CNY"]] },
  { id: "sea", name: "Southeast Asia & Oceania", q: ["Southeast Asia economy", "Singapore business", "Australia economy"], mk: [["^STI", "Straits Times"], ["^AXJO", "ASX 200"], ["SGD=X", "USD / SGD"]] },
  { id: "latam", name: "Latin America", q: ["Latin America economy", "Brazil economy", "Mexico economy"], mk: [["^BVSP", "Bovespa"], ["^MXX", "IPC Mexico"], ["BRL=X", "USD / BRL"]] }
];

export function toolSearches(id, p) {
  const ind = p.industry || "business";
  if (id.startsWith("region-")) {
    const r = REGIONS.find(x => x.id === id.slice(7));
    return r ? r.q.map(q => ({ q, days: 2, label: q.replace(/^India /, "India: ") })) : [];
  }
  if (id === "deals") return [
    { q: "acquire crore India", days: 7, label: "M&A in India", must: "deal" },
    { q: "acquisition stake India", days: 7, label: "M&A in India", must: "deal" },
    { q: "acquisition billion deal", days: 7, label: "Global M&A", must: "deal" },
    { q: "merger billion", days: 7, label: "Global M&A", must: "deal" },
    { q: "startup raises crore", days: 7, label: "Funding rounds", must: "fund" },
    { q: "raises million Series funding", days: 7, label: "Funding rounds", must: "fund" },
    { q: `"${ind}" acquires`, days: 14, label: `Deals in ${ind}`, must: "deal" },
    { q: `"${ind}" stake`, days: 14, label: `Deals in ${ind}`, must: "deal" }];
  if (id === "talent") return [
    { q: "layoffs India", days: 7, label: "Layoffs & restructuring", must: "talent" },
    { q: "hiring freshers India IT", days: 7, label: "Hiring", must: "talent" },
    { q: "H-1B visa", days: 7, label: "Visas & mobility", must: "talent" },
    { q: "salary hike 2027 India", days: 14, label: "Pay & attrition", must: "talent" },
    { q: `"${ind}" talent shortage India`, days: 14, label: `Talent in ${ind}`, must: "talent" }];
  if (id === "expansion") {
    // Your field first: rivals opening labs or sites, and expansions across the reader's own lines of business.
    const rivals = [...new Set([...(p.watch || []).map(c => String(c.name || "").split("/")[0].trim()), ...(p.competitors || [])].filter(Boolean))];
    const EXPQ = '(expands OR expansion OR "new lab" OR "new laboratory" OR "new facility" OR opens OR inaugurates OR acquires OR invests OR "new site")';
    const chunk = (a, n) => a.reduce((o, x, i) => (i % n ? o[o.length - 1].push(x) : o.push([x]), o), []);
    const lines = (p.lines && p.lines.length ? p.lines.map(l => l.q) : industryQueries(p).slice(0, 4));
    return [
      ...chunk(rivals, 6).map(c => ({ q: `(${c.map(n => `"${n}"`).join(" OR ")}) ${EXPQ}`, days: 30, label: "At your rivals", must: "anyexp", names: c })),
      ...lines.slice(0, 5).map(q => ({ q: `(${q}) ${EXPQ}`, days: 21, label: "In your industry", must: "exp" })),
      ...EXPANSION_BASE(ind)];
  }
  return [];
}
const EXPANSION_BASE = ind => [
    { q: '"global capability centre" India', days: 14, label: "GCC launches", must: "exp" },
    { q: "GCC India opens", days: 14, label: "GCC launches", must: "exp" },
    { q: "opens new office India", days: 14, label: "New offices & campuses", must: "exp" },
    { q: "manufacturing plant India investment", days: 14, label: "Plants & factories", must: "exp" },
    { q: "data centre India investment", days: 14, label: "Data centres", must: "exp" },
    { q: `"${ind}" expands`, days: 14, label: `Expansion in ${ind}`, must: "exp" },
    { q: "Indian company expands overseas", days: 14, label: "Indian firms going global", must: "exp" }];

// Deal size from a headline, in US dollars. fx: { INR, EUR, GBP } units of currency per USD.
export function dealValue(title, fx = {}) {
  const t = String(title || "").replace(/,/g, "");
  const inr = fx.INR || 90, eur = fx.EUR || 0.9, gbp = fx.GBP || 0.78;
  let m = t.match(/(?:\$|US\$|USD)\s?(\d+(?:\.\d+)?)\s?(trillion|tn|billion|bn|b|million|mn|m)\b/i);
  if (m) return +m[1] * ({ trillion: 1e12, tn: 1e12, billion: 1e9, bn: 1e9, b: 1e9, million: 1e6, mn: 1e6, m: 1e6 }[m[2].toLowerCase()]);
  m = t.match(/(?:₹|Rs\.?|INR)\s?(\d+(?:\.\d+)?)\s?(lakh crore|crore|cr|lakh)\b/i) || t.match(/\b(\d+(?:\.\d+)?)\s?(lakh crore|crore)\b/i);
  if (m) return (+m[1] * ({ "lakh crore": 1e12, crore: 1e7, cr: 1e7, lakh: 1e5 }[m[2].toLowerCase()])) / inr;
  m = t.match(/(€|£|EUR|GBP)\s?(\d+(?:\.\d+)?)\s?(billion|bn|million|mn|m)\b/i);
  if (m) { const v = +m[2] * (/b/i.test(m[3]) ? 1e9 : 1e6); return /€|EUR/i.test(m[1]) ? v / eur : v / gbp; }
  return null;
}

const CITIES = ["Bengaluru", "Bangalore", "Hyderabad", "Chennai", "Pune", "Mumbai", "Delhi", "Gurugram", "Gurgaon", "Noida", "Kolkata", "Ahmedabad", "Kochi", "Coimbatore", "Jaipur", "Indore", "Chandigarh", "Thiruvananthapuram", "Visakhapatnam", "Bhubaneswar", "Nagpur", "Mysuru", "GIFT City",
  "Dubai", "Abu Dhabi", "Riyadh", "Singapore", "London", "New York", "Texas", "California", "Tokyo", "Frankfurt", "Paris", "Amsterdam", "Toronto", "Sydney", "Manila", "Kuala Lumpur", "Jakarta", "Ho Chi Minh"];
const ALIAS = { Bangalore: "Bengaluru", Gurgaon: "Gurugram" };
export function cityOf(title) {
  const t = String(title || "");
  for (const c of CITIES) if (new RegExp(`\\b${c}\\b`, "i").test(t)) return ALIAS[c] || c;
  return null;
}

// Headline filters: Google News matches loosely, so moves only keep headlines that describe a move.
const LEAD = /\b(appoint\w*|names?|named|elevat\w*|promot\w*|resign\w*|steps? down|quits?|exits?|joins?|hires?|takes? over|succeeds?|new (ceo|cfo|cto|coo|md|chair\w*|head)|to lead|reshuffle|removes?|ousted|sacked|fired|management change|top deck)\b/i;
const DEAL = /\b(acquir\w*|buys?|bought|merger|merges?|stake|takeover|to buy)\b/i;
const FUND = /\b(raises?|raised|secures?) (\$|rs\.?|₹|inr|usd|us\$|€|£|\d)|\b(funding|ipo|series [a-h]|valuation|pre-ipo)\b/i;
const EXP = /\b(opens?|opened|launch\w*|inaugurat\w*|sets? up|expands?|expansion|new (office|centre|center|campus|facility|plant|hub)|data cent(re|er)s?|gcc|capability cent(re|er)|invests?|investment|to build|breaks ground|commission\w*)\b/i;
const TALENT = /\b(lay ?offs?|laid off|job cuts?|cuts? \d[\d,]* jobs|hiring|hires?|recruit\w*|jobs?|visas?|h-1b|perm|green card|salar(y|ies)|pay (hike|rise)s?|increments?|attrition|workforce|headcount|employees|staff|talent|freshers?|restructur\w*|roles)\b/i;
const NOISE = /\b(talent|customer|user|land|client) acquisition\b|acquisition cost|^list of \d+|stock price|share price|price target|company & people|quote and history|holding history|form 8\.3|share positions|death cross|golden cross|balance sheet|stock forum|stock chart|seasonal returns|options chain|income statement|cash flow statement|historical (data|prices)|key statistics|\(\w{1,8}\.\w{1,3}\) (stock|profile|holders|analysis|financials)|\bis rated (buy|sell|hold)\b|\b(to )?(participate|present|presenting|speak) (in|at) .*(conference|call series|summit|forum|fireside)|\bcall series\b|\bto host (conference|earnings|investor)|\bwebcast\b|\binvestor day\b|\binsider\b|\b(sold|sells|bought|buys) \$?[\d.,]+ ?(million|m|k)? (of|worth of) (stock|shares)|\bform (4|13f)\b|\b13f\b|\bshort position|\bdiscloses? .*(position|interest|holding)|\bholdings? (in|history|disclosure)|\bshould (investors|you) (worry|buy|sell)|\bis it (time|too late)|\bstocks? to (buy|watch|sell)|\btop \d+ .*stocks\b|\bbest .*stocks\b|\bhere'?s why\b|\bundervalued\b|\bovervalued\b|\bprice prediction\b|\bfair value\b|\bintrinsic value\b|\bvaluation (check|after)|\bin the spotlight|\bback in the spotlight|\bdrawing attention|\bgetting attention|\bon the move\b|\btrend could be\b|\bgf score\b|\bmarket (size|share|report|outlook)\b|\bmarket to (reach|exceed|grow|hit)\b|\bcagr\b|\bmarket worth\b|\bnet worth\b|\bstock (could|may|might) (trade|be)|\bwhich of the top\b|\bweekly report on share repurchases\b|\bhedge funds?\b|\bstocks? popular\b|\branks among\b|\bpay \$\d{1,3},\d{3}\b|\bnow covered by\b|\binitiates? coverage\b|\bearnings call transcript\b|\bcall transcript\b|^[A-Z0-9_]{12,}$|\bexercised (stock )?options\b|\bsold [\d,]+ shares\b|\bbought [\d,]+ shares\b|\bmarket (to exceed|forecast)\b|\banalyst (insights|ratings)|\bestimates and forecasts\b|\) cash flow$|\bregulatory news \(|\bstock price and data\b|\bgets an? (buy|sell|hold)\b|\blooks? (cheap|expensive|attractive)\b|\brun continues\b|\b(is|still) a (buy|sell)\b|\bshould you (buy|sell|own)\b|\bbuy the dip\b|\bstock (soars|jumps|surges|slides|falls|drops|rises|climbs|gains|tumbles)\b|\b(underperforms|outperforms)\b|\bwhen compared to competitors\b|\bfalls .* underperforms\b/i;
// Medical stories that collide with company acronyms (ALS the disease, not ALS Limited).
// Disease and patient-care words: a sign the story is about an illness, not a company.
// Pharma business words (clinical trial, FDA, therapeutics) are left out on purpose: they are real news for labs and CROs.
const MED = /\b(disease|patients?|symptoms?|cure|caregivers?|ice bucket|gehrig|mnd|amyotrophic|sclerosis|neurone|brain|sufferers?)\b/i;
const SPORT = /\b(cricket|ipl|t20|odi|test match|wickets?|innings|football|soccer|fifa|premier league|la liga|nba|nfl|olympic\w*|tennis|grand prix|formula 1|f1|kabaddi|hockey|batsman|bowler|striker|goalkeeper|century|hat-?trick|cricketer|squad|world cup|test series|semi-?finals?|ranji)\b/i;
const ENT = /\b(movie|film|actor|actress|bollywood|kollywood|tollywood|hollywood|box office|trailer|album|singer|celebrity|web series|ott release|reality show|bigg boss)\b/i;
export function offTopic(t, allow = {}) {
  return (!allow.med && MED.test(t)) || (!allow.sport && SPORT.test(t)) || (!allow.ent && ENT.test(t));
}
const CORP = /\b(shares?|profit|revenue|earnings|results|dividend|guidance|acquir\w*|acquisition|merger|stake|takeover|deal|contract|ceo|cfo|chair\w*|appoint\w*|directors?|board|laborator\w*|labs?|testing|inspection|certif\w*|asx|nse|bse|ipo|invest\w*|expan\w*|facility|plant|buyback|outlook|forecast|quarter\w*|record|sales|orders?)\b/i;
const esc = w => w.replace(/[.&*+?^${}()|[\]\\]/g, "\\$&");
// Is this headline about this company?
export function nameIn(title, name, ctx = []) {
  const t = String(title || ""), lt = t.toLowerCase();
  let words = String(name || "").replace(/\b(ltd|limited|pvt|private|inc|india|corp|corporation|the|and)\b\.?/gi, "").trim().split(/\s+/).filter(Boolean);
  // Generic corporate words don't identify anyone: "Eurofins Scientific" is "Eurofins".
  const core = words.filter(w => !/^(scientific|group|global|holdings|international|laboratories|plc|sa|ag|se|nv|company|co\.?)$/i.test(w));
  if (core.length) words = core;
  const word = words[0] || "";
  if (!word) return true;
  // Two-word names must appear in full: "Charles River" is not "King Charles", "SGS Pharma" is not "Syrma SGS".
  if (words.length > 1) {
    const phrase = words.slice(0, 2).join(" ").toLowerCase(), at = lt.indexOf(phrase);
    return at >= 0 && (at === 0 || !/[a-z]/.test(lt[at - 1]));
  }
  if (!ambiguous(word)) return new RegExp(`(^|[^a-z])${esc(word.toLowerCase())}`).test(lt);
  // Acronyms: capitals, whole word.
  const caps = /^[A-Z&.]{2,6}$/.test(word);
  if (!new RegExp(`(^|[^A-Za-z])${esc(word)}([^A-Za-z]|$)`, caps ? "" : "i").test(t)) return false;
  // "ALS Limited" is safe. A bare "ALS" needs a business signal and no medical one.
  if (new RegExp(`(^|[^A-Za-z])${esc(word)}\\s+(limited|ltd|group|global|sa|ag|plc|inc|holdings)\\b`, "i").test(t)) return true;
  if (MED.test(t)) return false;
  return CORP.test(t) || ctx.some(k => new RegExp(`\\b${esc(k)}`).test(lt));
}
const BIZ = /\b(partners?(hip)?|deal|wins?|won|signs?|ties? up|collaborat\w*|contract|mou|launch\w*|expands?|opens?)\b/i;
export function keep(must, title, name, ctx, g = {}) {
  if (!must) return true;
  const t = String(title || ""), lt = t.toLowerCase();
  if (NOISE.test(t)) return false;
  // The reader's own list of look-alike meanings ("motor neurone disease") always wins.
  if ((g.clash || []).some(c => lt.includes(c))) return false;
  if (must === "lead") return LEAD.test(t);
  // A leadership story that names one of these companies or people.
  if (must === "anylead") return LEAD.test(t) && (g.names || []).some(n => nameIn(t, n));
  if (must === "anyperson") return !offTopic(t, g.allow) && (g.names || []).some(n => { const last = n.trim().split(/\s+/).pop().toLowerCase(); return last.length > 2 && new RegExp(`(^|[^a-z])${esc(last)}([^a-z]|$)`).test(lt); });
  if (must === "fieldlead") return LEAD.test(t) && (!g.field || !g.field.length || !!fieldHit(t, g.field));
  // Industry stories must name something in the reader's field, not just match a loose search.
  if (g.field && g.field.length && !fieldHit(t, g.field)) return false;
  if (must === "field") return !offTopic(t, g.allow);
  if (must === "deal") return DEAL.test(t);
  if (must === "fund") return FUND.test(t);
  if (must === "talent") return TALENT.test(t);
  if (must === "exp") return EXP.test(t) && !/\b(share price|stock|ipo)\b/i.test(t);
  if (must === "anyexp") return EXP.test(t) && !/\b(share price|stock|ipo)\b/i.test(t) && (g.names || []).some(n => nameIn(t, n));
  if (must === "topic") return !offTopic(t, g.allow);
  const exact = g.full && g.full.length > 3 && lt.includes(g.full.toLowerCase());
  // Multi-word names ("Eurofins Scientific") are distinctive; one-word names also have to avoid off-topic stories.
  const distinct = /\s/.test(String(name || "").replace(/\b(ltd|limited|pvt|private|inc|india|corp|corporation)\b\.?/gi, "").trim());
  const about = exact || ((distinct || !offTopic(t, g.allow)) && nameIn(t, name, ctx));
  if (must === "name") return about;
  if (must === "move") return about && (LEAD.test(t) || DEAL.test(t) || FUND.test(t) || BIZ.test(t));
  if (must === "person") {
    // Surname must be in the headline; people without a company need a business signal too.
    const last = String(name || "").trim().split(/\s+/).pop().toLowerCase();
    if (!last || !new RegExp(`(^|[^a-z])${esc(last)}([^a-z]|$)`).test(lt)) return false;
    if (offTopic(t, g.allow)) return false;
    const org = String(g.org || "").toLowerCase().split(/\s+/)[0];
    return (org && org.length > 2 && lt.includes(org)) || LEAD.test(t) || DEAL.test(t) || FUND.test(t) || CORP.test(t);
  }
  return true;
}

// What the front page mixes together, and how many from each desk.
export const FRONT_MIX = [["company", 3], ["moves", 2], ["industry", 2], ["india", 2], ["world", 2], ["tech", 1], ["city", 1]];

export const MARKETS = [
  ["^NSEI", "Nifty 50"], ["^BSESN", "Sensex"], ["INR=X", "USD / INR"], ["BZ=F", "Brent crude"],
  ["GC=F", "Gold"], ["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^N225", "Nikkei 225"]
];
