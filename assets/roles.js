// The nine leadership lenses. Each decides what Dossier puts first and how the AI frames advice.

export const ROLES = [
  { id: "ceo", name: "CEO", full: "Chief Executive Officer", desks: ["company", "moves", "industry", "india", "world", "tech", "city"],
    cares: "growth, competition, capital allocation, big bets and risks to the whole business" },
  { id: "md", name: "MD", full: "Managing Director", desks: ["company", "india", "industry", "moves", "city", "world", "tech"],
    cares: "regional growth, operations, regulation, key accounts and people" },
  { id: "chair", name: "Chairman", full: "Chairman of the Board", desks: ["world", "india", "company", "moves", "industry", "tech", "city"],
    cares: "governance, long-term strategy, systemic risk, CEO performance and shareholder value" },
  { id: "founder", name: "Founder", full: "Founder", desks: ["moves", "tech", "industry", "company", "india", "world", "city"],
    cares: "funding climate, product bets, talent, competitive threats and exits" },
  { id: "cfo", name: "CFO", full: "Chief Financial Officer", desks: ["india", "world", "company", "moves", "industry", "tech", "city"],
    cares: "rates, currency, cost of capital, margins, cash, tax and deal valuations" },
  { id: "cto", name: "CTO", full: "Chief Technology Officer", desks: ["tech", "industry", "company", "moves", "world", "india", "city"],
    cares: "AI and technology shifts, build vs buy, security, talent and platform bets" },
  { id: "cro", name: "CRO", full: "Chief Revenue Officer", desks: ["company", "industry", "moves", "city", "india", "tech", "world"],
    cares: "demand, pricing, key client moves, pipeline risk and competitor wins" },
  { id: "cmo", name: "CMO", full: "Chief Marketing Officer", desks: ["industry", "tech", "company", "moves", "city", "india", "world"],
    cares: "brand, customers, media and ad spend, AI in marketing and competitor positioning" },
  { id: "cbo", name: "CBO", full: "Chief Business Officer", desks: ["moves", "company", "industry", "india", "world", "city", "tech"],
    cares: "partnerships, M&A, new markets, expansions and GCC launches" }
];

const RULES = [
  [/\b(chair(man|person|woman)?|board chair)\b/i, "chair"],
  [/\b(cfo|chief financial|finance director|head of finance|treasurer|controller)\b/i, "cfo"],
  [/\b(cto|chief technology|cio|chief information|chief digital|head of (engineering|technology))\b/i, "cto"],
  [/\b(cro|chief revenue|chief sales|head of sales|sales director|vp sales)\b/i, "cro"],
  [/\b(cmo|chief marketing|head of marketing|marketing director|brand director)\b/i, "cmo"],
  [/\b(cbo|chief business|business development|head of strategy|chief strategy|partnerships)\b/i, "cbo"],
  [/\b(co-?founder|founder)\b/i, "founder"],
  [/\b(managing director|\bmd\b|country head|director)\b/i, "md"],
  [/\b(ceo|chief executive|president|owner|proprietor)\b/i, "ceo"]
];

// Guess the lens from a LinkedIn title. "Founder & CEO" reads as CEO; a plain founder as Founder.
export function guessRole(title) {
  const t = String(title || "");
  if (/\bceo\b|chief executive/i.test(t)) return "ceo";
  for (const [re, id] of RULES) if (re.test(t)) return id;
  return "ceo";
}

export const role = id => ROLES.find(r => r.id === id) || ROLES[0];

// Front page mix in the role's order: more stories from the desks that matter most.
export function frontMix(id) {
  const order = role(id).desks;
  const counts = [3, 3, 2, 2, 1, 1, 1];
  return order.map((d, i) => [d, counts[i] || 1]);
}
