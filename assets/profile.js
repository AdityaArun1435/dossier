// Profile: what Dossier knows about the reader. Stored only on their device.

export const KEY = "dossier.profile.v1";
export const PREFS = "dossier.prefs.v1";

export const FIELDS = [
  ["name", "Your name", "text"],
  ["role", "Role / title", "text"],
  ["company", "Company", "text"],
  ["industry", "Industry", "text"],
  ["sector_keywords", "Sector keywords", "list"],
  ["competitors", "Competitors to watch", "list"],
  ["clients_or_partners", "Key clients or partners", "list"],
  ["city", "City", "text"],
  ["country", "Country", "text"],
  ["regions", "Markets / regions you operate in", "list"],
  ["stock_tickers", "Stock tickers (Yahoo format, e.g. TCS.NS)", "list"],
  ["focus", "Topics you care about", "list"],
  ["lens", "How you think about the business (one line)", "text"]
];
export const REQUIRED = ["name", "role", "company", "industry", "city"];

export const SAMPLE = {
  name: "Sample Executive", role: "Managing Director", company: "Sample Engineering Pvt Ltd",
  industry: "Industrial automation", sector_keywords: ["robotics", "factory automation", "industrial IoT"],
  competitors: ["ABB India", "Siemens Ltd", "Honeywell Automation India"], clients_or_partners: ["Tata Motors"],
  city: "Chennai", country: "India", regions: ["India", "Middle East"], stock_tickers: ["ABB.NS", "SIEMENS.NS"],
  focus: ["manufacturing policy", "capex cycle", "talent"], lens: "Mid-size B2B firm, growth and margins first",
  sample: true
};

const list = v => Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).slice(0, 12)
  : String(v || "").split(/[,;\n]/).map(x => x.trim()).filter(Boolean).slice(0, 12);

export function normalise(raw) {
  const p = {};
  for (const [k, , type] of FIELDS) {
    const v = raw ? raw[k] : undefined;
    p[k] = type === "list" ? list(v) : String(v ?? "").trim().slice(0, 160);
  }
  p.stock_tickers = p.stock_tickers.filter(t => /^[\^A-Za-z0-9.=\-&]{1,24}$/.test(t)).slice(0, 8);
  if (!p.country) p.country = "India";
  if (raw && raw.sample) p.sample = true;
  return p;
}

export function missing(p) { return REQUIRED.filter(k => !p[k]); }

// Pull the JSON card out of whatever the AI replied with (code fences, extra prose).
export function parseCard(text) {
  const s = String(text || "");
  const start = s.indexOf("{"), end = s.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("I couldn't find the profile card. Copy the whole reply, including the { and } brackets.");
  let obj;
  try { obj = JSON.parse(s.slice(start, end + 1).replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1")); }
  catch { throw new Error("The card looks damaged. Ask your AI to resend it as valid JSON only, then paste again."); }
  const p = normalise(obj);
  const m = missing(p);
  if (m.length) throw new Error(`The card is missing: ${m.join(", ")}. Add them below or ask your AI to fill them in.`);
  return p;
}

export function setupPrompt() {
  return `I'm setting up Dossier, a private daily briefing app. I have attached my LinkedIn profile as a PDF. If nothing is attached, ask me to attach it or paste my profile text.

Read it and reply with ONLY this JSON card, filled in. No other text.

{
  "name": "my full name",
  "role": "my current title",
  "company": "my current company",
  "industry": "my company's industry in 2-4 words",
  "sector_keywords": ["3 to 6 search keywords for my sector"],
  "competitors": ["3 to 6 real competitors of my current company"],
  "clients_or_partners": ["major clients or partners if known, else empty"],
  "city": "the city I work in",
  "country": "country",
  "regions": ["markets my company operates in"],
  "stock_tickers": ["Yahoo Finance tickers for my company and listed competitors, e.g. TCS.NS, INFY.NS. Only real listed companies"],
  "focus": ["4 to 6 topics a person in my role should track"],
  "lens": "one line on what matters most to me in my role"
}

Use your knowledge and a web search if needed to fill competitors and tickers accurately. Leave a list empty rather than guess.`;
}

export function summary(p) {
  const parts = [
    `${p.name}, ${p.role} at ${p.company} (${p.industry}), based in ${p.city}, ${p.country}.`,
    p.regions.length && `Operates in: ${p.regions.join(", ")}.`,
    p.competitors.length && `Competitors: ${p.competitors.join(", ")}.`,
    p.clients_or_partners.length && `Key clients/partners: ${p.clients_or_partners.join(", ")}.`,
    p.focus.length && `Cares about: ${p.focus.join(", ")}.`,
    p.lens && `Lens: ${p.lens}.`
  ];
  return parts.filter(Boolean).join(" ");
}

export function initials(p) {
  return (p && p.name ? p.name : "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
}
