// The desks and the news searches behind each one, built from the reader's profile.

const or = arr => arr.filter(Boolean).map(s => (/\s/.test(s) ? `"${s}"` : s)).join(" OR ");

export const DESKS = [
  { id: "company", name: "My Company & Rivals", kicker: "Watchlist", blurb: "Your company and the competitors you track." },
  { id: "moves", name: "Industry Moves", kicker: "People & Deals", blurb: "Appointments, exits, deals and the people who shape your field." },
  { id: "industry", name: "My Industry", kicker: "Sector", blurb: "Trends, deals and rules shaping your sector." },
  { id: "india", name: "India Desk", kicker: "Economy & Policy", blurb: "RBI, budget, tax and policy moves." },
  { id: "world", name: "World Desk", kicker: "Geopolitics & Markets", blurb: "The global picture: rates, trade, conflict." },
  { id: "tech", name: "Tech & AI Desk", kicker: "Technology", blurb: "What AI and tech shifts mean for your industry." },
  { id: "city", name: "My City", kicker: "Local", blurb: "Business, infrastructure and events near you." }
];

// "Ravi Kumar (Acme Ltd)" -> { name: "Ravi Kumar", org: "Acme Ltd" }
export function person(entry) {
  const m = String(entry || "").match(/^\s*([^()]+?)\s*(?:\(([^()]*)\))?\s*$/);
  return m ? { name: m[1].trim(), org: (m[2] || "").trim() } : { name: String(entry || "").trim(), org: "" };
}

// Each search: { q, days, label, person? }
export function searches(id, p) {
  const ind = p.industry || "business";
  const country = p.country || "India";
  switch (id) {
    case "company":
      return [{ q: `"${p.company}"`, days: 14, label: p.company },
        ...p.competitors.slice(0, 5).map(c => ({ q: `"${c}"`, days: 7, label: c }))];
    case "moves": {
      const people = (p.people || []).slice(0, 10).map(person).filter(x => x.name)
        .map(x => ({ q: `"${x.name}"${x.org ? ` ${x.org}` : ""}`, days: 30, label: x.name, person: x.org ? `${x.name} (${x.org})` : x.name }));
      const firms = [p.company, ...p.competitors].filter(Boolean).slice(0, 5)
        .map(c => ({ q: `"${c}"`, days: 14, label: "You and your rivals", must: "move", name: c }));
      const i = `"${ind}"`;
      return [...people, ...firms,
        { q: `${i} appointed`, days: 7, label: "Leadership changes in your industry", must: "lead" },
        { q: `${i} CEO`, days: 7, label: "Leadership changes in your industry", must: "lead" },
        { q: `${i} acquires`, days: 7, label: "Acquisitions & mergers", must: "deal" },
        { q: `${i} stake`, days: 7, label: "Acquisitions & mergers", must: "deal" },
        { q: `${i} raises funding`, days: 7, label: "Funding & IPOs", must: "fund" },
        { q: `${i} IPO`, days: 7, label: "Funding & IPOs", must: "fund" }];
    }
    case "industry":
      return [{ q: `${ind} ${country}`, days: 3, label: ind },
        ...(p.sector_keywords.length ? [{ q: `${or(p.sector_keywords.slice(0, 4))} ${country}`, days: 3, label: "Sector" }] : []),
        { q: `${ind} acquisition OR funding OR regulation`, days: 7, label: "Deals & rules" }];
    case "india":
      return [{ q: `RBI OR "Indian economy" OR GST OR SEBI OR "Union Budget"`, days: 2, label: "Economy & policy" },
        { q: `India government policy business`, days: 2, label: "Government" }];
    case "world":
      return [{ q: `"Federal Reserve" OR "global economy" OR tariffs OR "oil prices"`, days: 2, label: "Global economy" },
        { q: `geopolitics OR war OR sanctions OR summit`, days: 1, label: "Geopolitics" },
        ...p.regions.filter(r => !/^india$/i.test(r)).slice(0, 2).map(r => ({ q: `${r} economy business`, days: 3, label: r }))];
    case "tech":
      return [{ q: `"artificial intelligence" ${ind}`, days: 7, label: `AI in ${ind}` },
        { q: `"generative AI" enterprise OR OpenAI OR Anthropic OR Google Gemini`, days: 3, label: "AI industry" }];
    case "city":
      return [{ q: `${p.city} business OR investment OR infrastructure`, days: 4, label: p.city },
        { q: `${p.city} metro OR airport OR port OR "industrial park"`, days: 7, label: "Infrastructure" }];
    default:
      return [];
  }
}

// Headline filters: Google News matches loosely, so moves only keep headlines that describe a move.
const LEAD = /\b(appoint\w*|names?|named|elevat\w*|promot\w*|resign\w*|steps? down|quits?|exits?|joins?|hires?|takes? over|succeeds?|new (ceo|cfo|cto|coo|md|chair\w*|head)|to lead|reshuffle|removes?|ousted|sacked|fired|management change|top deck)\b/i;
const DEAL = /\b(acquir\w*|buys?|bought|merger|merges?|stake|takeover|to buy)\b/i;
const FUND = /\b(raises?|raised|secures?) (\$|rs\.?|₹|inr|usd|us\$|€|£|\d)|\b(funding|ipo|series [a-h]|valuation|pre-ipo)\b/i;
const NOISE = /\b(talent|customer|user|land|client) acquisition\b|acquisition cost|^list of \d+|stock price|share price|price target/i;
const BIZ = /\b(partners?(hip)?|deal|wins?|won|signs?|ties? up|collaborat\w*|contract|mou|launch\w*|expands?|opens?)\b/i;
export function keep(must, title, name) {
  if (!must) return true;
  const t = String(title || "");
  if (NOISE.test(t)) return false;
  if (must === "lead") return LEAD.test(t);
  if (must === "deal") return DEAL.test(t);
  if (must === "fund") return FUND.test(t);
  if (must === "move") {
    const word = String(name || "").replace(/\b(ltd|limited|pvt|private|inc|india|corp|corporation|the|and|&)\b/gi, "").trim().split(/\s+/)[0] || "";
    return (!word || t.toLowerCase().includes(word.toLowerCase())) && (LEAD.test(t) || DEAL.test(t) || FUND.test(t) || BIZ.test(t));
  }
  return true;
}

// What the front page mixes together, and how many from each desk.
export const FRONT_MIX = [["company", 3], ["moves", 2], ["industry", 2], ["india", 2], ["world", 2], ["tech", 1], ["city", 1]];

export const MARKETS = [
  ["^NSEI", "Nifty 50"], ["^BSESN", "Sensex"], ["INR=X", "USD / INR"], ["BZ=F", "Brent crude"],
  ["GC=F", "Gold"], ["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^N225", "Nikkei 225"]
];
