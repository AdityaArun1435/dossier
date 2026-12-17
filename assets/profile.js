// Profile: what Dossier knows about the reader. Stored only on their device.
import { ROLES, guessRole } from "./roles.js";
import { parseWatch, watchText } from "./watch.js";
import { parseBets, betText, bets } from "./bets.js";
export { parseBet, parseBets, betText, bets } from "./bets.js";

export const KEY = "dossier.profile.v1";
export const PREFS = "dossier.prefs.v1";

export const FIELDS = [
  ["name", "Your name", "text"],
  ["role", "Role / title", "text"],
  ["company", "Company", "text"],
  ["company_full", "Company's full registered name (e.g. ALS Limited)", "text"],
  ["industry", "Industry", "text"],
  ["sector_keywords", "Sector keywords", "list"],
  ["competitors", "Competitors to watch", "list"],
  ["clients_or_partners", "Key clients or partners", "list"],
  ["priorities", "What you're working on now, one per line: Project | rivals | search words (e.g. Hyderabad discovery lab | Syngene, Sai Life Sciences | discovery chemistry, medicinal chemistry)", "bets"],
  ["people", "People to follow, as Name (Company)", "list"],
  ["city", "City", "text"],
  ["country", "Country", "text"],
  ["regions", "Markets / regions you operate in", "list"],
  ["name_clashes", "Other things these company names mean, to keep out of your news (e.g. ALS: motor neurone disease)", "list"],
  ["company_ticker", "Your company's stock ticker (Yahoo format, e.g. ALQ.AX)", "text"],
  ["watch", "Your rivals (up to 20)", "watch"],
  ["stock_tickers", "Other stocks to watch", "list"],
  ["focus", "Topics you care about", "list"],
  ["lens", "How you think about the business (one line)", "text"],
  ["avoid", "News to leave out (words or topics, e.g. cricket, crypto)", "list"]
];
export const REQUIRED = ["name", "role", "company", "industry", "city"];

export const SAMPLE = {
  name: "Sample Executive", role: "Managing Director", company: "Sample Engineering Pvt Ltd",
  industry: "Industrial automation", sector_keywords: ["robotics", "factory automation", "industrial IoT"],
  competitors: ["ABB India", "Siemens Ltd", "Honeywell Automation India"], clients_or_partners: ["Tata Motors"],
  people: ["Sanjiv Mehta (ABB India)", "Sunil Mathur (Siemens Ltd)", "N Chandrasekaran (Tata Sons)"],
  city: "Chennai", country: "India", regions: ["India", "Middle East"], stock_tickers: ["ABB.NS", "SIEMENS.NS"],
  focus: ["manufacturing policy", "capex cycle", "talent"], lens: "Mid-size B2B firm, growth and margins first",
  sample: true
};

const list = v => Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).slice(0, 12)
  : String(v || "").split(/[;\n]|,(?![^()]*\))/).map(x => x.trim()).filter(Boolean).slice(0, 12);

// Read a people list out of an AI reply: prefers a "PEOPLE:" line, else the whole text.
export function parsePeople(text) {
  const s = String(text || "");
  const m = s.match(/PEOPLE:\s*(.+)/i);
  return list((m ? m[1] : s).replace(/[*_`]/g, "")).map(x => x.replace(/^[-\d.\s]+/, "").trim()).filter(x => x.length > 2 && x.length < 90).slice(0, 24);
}

export function normalise(raw) {
  const p = {};
  for (const [k, , type] of FIELDS) {
    const v = raw ? raw[k] : undefined;
    p[k] = type === "list" ? list(v) : type === "bets" ? parseBets(v).map(betText) : type === "watch" ? parseWatch(Array.isArray(v) ? v.map(x => typeof x === "string" ? x : watchText([x])).join("\n") : v) : String(v ?? "").trim().slice(0, 160);
  }
  p.people = p.people.slice(0, 24);
  p.company_ticker = /^[\^A-Za-z0-9.=\-&]{1,24}$/.test(p.company_ticker) ? p.company_ticker.toUpperCase() : "";
  p.stock_tickers = p.stock_tickers.filter(t => /^[\^A-Za-z0-9.=\-&]{1,24}$/.test(t)).slice(0, 8);
  if (!p.country) p.country = "India";
  // One general view for everyone: no CEO/CFO lenses. The person's own job title frames the AI advice.
  p.lensRole = "team";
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

First, read my profile and reply with one short message that I can confirm in a word. Don't ask me open questions. Write it like this:
"From your profile, it looks like you're working on: 1) ... 2) ... (new sites or labs, launches, deals, markets or big hires; the Projects and recent posts often show them). I'd watch: ... (the clients, deals and companies that matter most to that work). I'd leave out: nothing yet. Reply ok, or tell me what to change."
Then wait for my reply.

When I reply, write the card: reply with ONLY this JSON card, filled in. No other text. Use what I confirmed or corrected for priorities, clients_or_partners, watch, focus, lens and avoid. If I just say ok, or don't change something, use your guess.

{
  "name": "my full name",
  "role": "my current title",
  "company": "my current company, as it is usually written in the news",
  "company_full": "the full registered name of my company, e.g. ALS Limited, SGS SA, Tata Consultancy Services Limited",
  "industry": "my company's industry in 2-4 words",
  "sector_keywords": ["3 to 6 search keywords for my sector"],
  "competitors": ["3 to 6 real competitors of my current company"],
  "clients_or_partners": ["major clients or partners if known, else empty"],
  "priorities": [{"name": "each thing I'm working on now, in a few words", "rivals": ["the companies I compete with on this specific thing, which may differ from my company's usual rivals"], "keywords": ["2 to 4 news search words for it"]}],
  "people": ["6 to 10 of the most relevant people for me to follow: leaders of my competitors and key clients, regulators or industry body heads in my sector, and notable people in my network. Format each as Name (Company). Only real people in their current roles"],
  "city": "the city I work in",
  "country": "country",
  "regions": ["markets my company operates in"],
  "name_clashes": ["for my company, its competitors and clients: other common meanings of their names that could appear in the news and be confused with them. Give words that signal the wrong meaning, e.g. for ALS: amyotrophic lateral sclerosis, motor neurone disease, ALS patients; for Shell: seashell; for Apollo: NASA mission. Empty if there is no clash"],
  "company_ticker": "Yahoo Finance ticker for my company if it is listed, e.g. ALQ.AX, else empty",
  "watch": ["up to 20 of my company's most relevant competitors worldwide, most important first, each written as 'Name | website domain | Yahoo ticker'. Leave the ticker out if the company is private, e.g. 'Eurofins | eurofins.com | ERF.PA' or 'Tentamus | tentamus.com |'"],
  "stock_tickers": ["Yahoo Finance tickers for my company and listed competitors, e.g. TCS.NS, INFY.NS. Only real listed companies"],
  "focus": ["4 to 6 topics a person in my role should track"],
  "lens": "one line on what matters most to me in my role",
  "avoid": ["words or topics I asked to leave out, else empty"]
}

Use your knowledge and a web search if needed to fill competitors and tickers accurately. Leave a list empty rather than guess.`;
}

export function summary(p) {
  const parts = [
    `${p.name}, ${p.role} at ${p.company} (${p.industry}), based in ${p.city}, ${p.country}.`,
    p.regions.length && `Operates in: ${p.regions.join(", ")}.`,
    p.competitors.length && `Competitors: ${p.competitors.join(", ")}.`,
    p.clients_or_partners.length && `Key clients/partners: ${p.clients_or_partners.join(", ")}.`,
    p.people && p.people.length && `People I follow: ${p.people.join(", ")}.`,
    p.priorities && p.priorities.length && `Working on now: ${bets(p).map(b => b.rivals.length ? `${b.name} (up against ${b.rivals.join(", ")})` : b.name).join("; ")}.`,
    p.focus.length && `Cares about: ${p.focus.join(", ")}.`,
    p.lens && `Lens: ${p.lens}.`,
    p.avoid && p.avoid.length && `Leave out: ${p.avoid.join(", ")}.`
  ];
  return parts.filter(Boolean).join(" ");
}

export function initials(p) {
  return (p && p.name ? p.name : "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
}
