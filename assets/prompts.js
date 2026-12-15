// Every prompt Dossier hands to the reader's AI app. Pure functions so they can be tested.
import { summary } from "./profile.js";
import { role } from "./roles.js";

export const LENGTHS = {
  quick: { label: "2 min", words: 250, items: 5 },
  standard: { label: "5 min", words: 600, items: 8 },
  deep: { label: "Deep dive", words: 1200, items: 12 }
};

export function today(d = new Date()) {
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

const RULES = `Rules:
- Search the web for the latest news before answering. Prefer reporting from the last 7 days.
- Every figure or claim needs its source and date. If you cannot verify something, say so plainly.
- Write for a busy senior executive: direct, specific, no hype, no filler, no generic advice.
- Always end with "Sources" listing the links you used.`;

function header(p, d) {
  const r = role(p.lensRole);
  return `You are my private chief of staff. Today is ${today(d)}.
About me: ${summary(p)}
My lens: read everything as ${p.role ? `the ${p.role}` : `a ${r.full}`} of ${p.company}. I care most about ${r.cares}.

${RULES}`;
}

export function headlines(items, max = 14) {
  if (!items || !items.length) return "";
  const lines = items.slice(0, max).map(i => `- ${i.title} (${i.source}${i.when ? ", " + i.when : ""})`);
  return `\n\nHeadlines my news feed picked up today. Verify them, use the ones that matter to me, and go beyond them:\n${lines.join("\n")}`;
}

export function brief(p, items, len = "quick", moves = [], d) {
  const L = LENGTHS[len] || LENGTHS.quick;
  const rivals = (p.watch && p.watch.length ? p.watch.map(w => String(w.name).split("/")[0].trim()) : p.competitors).slice(0, 20);
  const extra = len === "deep"
    ? `Then add "Rival scorecard": one line per rival with their latest move and date, and "On the radar": dated events in the next 30 days (results, regulatory deadlines, deal closings, conferences).`
    : len === "standard" ? `Then add "On the radar": dated events in the next 14 days that could move the industry.` : "";
  const lines = (items || []).slice(0, 18).map(i => `- ${i.company ? `[${i.company}] ` : ""}${i.title} (${i.source}${i.when ? ", " + i.when : ""})`);
  const mv = moves.length ? `\n\nRival share moves, last 30 days: ${moves.map(m => `${m.name} ${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(1)}%`).join("; ")}.` : "";
  return `${header(p, d)}

Task: Write my morning industry brief on ${p.industry}, readable in ${L.label}, about ${L.words} words.
I run this business and already know what is happening inside ${p.company}, so do not brief me on my own company. Brief me on everything around it.
Cover the ${L.items} most important developments across: my rivals${rivals.length ? ` (${rivals.join(", ")})` : ""}; deals and consolidation in the industry; regulation and policy that changes demand or compliance; my customers' industries; new technology, AI and automation in the field; and market moves, including rival share prices and the macro numbers that drive our demand.
For each: a bold one-line headline, two sentences of fact with the date, and one line starting "Why it matters:" on what it changes for the industry and players like us. State facts, not advice. Do not tell me what to do.
Rank by importance to the industry, not by how big the story is globally. ${extra}${lines.length ? `\n\nHeadlines my news feed picked up. Verify them, use the ones that matter, and go beyond them:\n${lines.join("\n")}` : ""}${mv}`;
}

export function deskBrief(p, desk, items, d) {
  return `${header(p, d)}

Task: Brief me on the "${desk.name}" (${desk.blurb.toLowerCase()}).
Give the 5 developments that matter most to me, each with what happened, the numbers, and "For you:" on the implication for my company.
Finish with one paragraph: what is the overall direction, and what would a sharp ${p.role} do about it now?${headlines(items)}`;
}

export function story(p, item, d) {
  return `${header(p, d)}

Task: Explain this story and what it means for me specifically.
Story: "${item.title}" (${item.source}${item.link ? ", " + item.link : ""})

Answer in this order: 1) What happened, in 3 sentences, with the key numbers. 2) Why it happened. 3) What it means for ${p.company} and for me as ${p.role}: direct and second-order effects. 4) What I should do or ask my team, if anything. Keep it under 300 words.`;
}

export function compare(p, d) {
  return `${header(p, d)}

Task: Compare ${p.company} with ${p.competitors.length ? p.competitors.join(", ") : "its main competitors (identify them)"}.
Use their latest results, announcements, deals, hiring and leadership changes from the last 90 days.
Give: a short table (company, latest revenue growth, margin if public, notable moves), then who is gaining ground and why, where ${p.company} is exposed, and 3 moves I should consider. Mark anything you cannot verify.`;
}

export function week(p, d) {
  return `${header(p, d)}

Task: Build my "week ahead" calendar for the next 7 days.
Include: RBI and US Fed or other central bank meetings, major data releases (India and global), quarterly results or AGMs of ${[p.company, ...p.competitors].join(", ")}, policy deadlines or government announcements relevant to ${p.industry}, and notable business events in ${p.city}.
Format: date, event, why it matters to me. Verify each date on an official or primary source and give the link. Leave out anything you cannot confirm.`;
}

export const PURPOSES = ["General introduction", "Sales / business development", "Partnership", "Investor or lender", "Hiring a senior leader", "Board or governance", "Negotiation"];

export function prep(p, who, purpose, notes, d) {
  return `${header(p, d)}

Task: Prepare me for a meeting.
Meeting with: ${who}
Purpose: ${purpose}${notes ? `\nMy notes: ${notes}` : ""}

Give me a one-page meeting brief:
1. Who they are: background, current role or business, size, ownership.
2. What has happened with them in the last 90 days (with sources).
3. Their likely priorities and pressures right now.
4. What they probably want from ${p.company}, and what we want from them.
5. Talking points tailored to my company and role.
6. Risks, sensitivities or red flags.
7. Five sharp questions I should ask.
8. One natural opening line.
If "${who}" is a private individual with little public information, say so and stick to what is publicly and professionally relevant.`;
}

// Questions about markets, companies, policy or work get today's headlines attached; anything else does not.
const BIZ = /\b(market|stock|share|nifty|sensex|rupee|inr|dollar|rate|rbi|fed|inflation|gdp|economy|policy|budget|tax|gst|tariff|trade|company|companies|competitor|rival|client|customer|revenue|profit|margin|cost|price|pricing|deal|acquisition|merger|funding|invest|ipo|hire|hiring|talent|salary|layoff|strategy|growth|expansion|expand|gcc|industry|sector|business|board|ceo|cfo|cto|leadership|ai|regulation|risk|supply|demand|export|import|oil|gold)\w*/i;
export const isBusiness = q => BIZ.test(String(q || ""));

export function ask(p, question, items, d) {
  return `${header(p, d)}

My question: ${question}

If my question is about business, markets, my company or my work: answer it for me specifically, using current information. Lead with the answer in two sentences, then the reasoning with evidence, then what I should do.
If it is not about business or work (for example food, travel, health, sport or general knowledge): just answer it normally and helpfully, and ignore my profile, my lens and the headlines below.${isBusiness(question) ? headlines(items, 8) : ""}`;
}

export function group(items, d) {
  return `Today is ${today(d)}. Write a morning brief for a WhatsApp group of Indian business leaders (CEOs, CFOs, MDs across different industries).

Search the web for the latest news first. Cover 6 items: 2 on India's economy and policy, 2 on global markets and geopolitics, 1 on markets (Nifty, rupee, oil, gold with today's levels), 1 on AI or technology in business.

Format it for WhatsApp exactly like this:
*Dossier · Morning Brief · <date>*

*1. <short headline>*
<two sentences: what happened and why it matters to business leaders>

(and so on)

_Sources: <publication names>_

Rules: under 1,300 characters in total, no links in the body, no emojis, no hashtags, plain factual tone. Every number must be from a source dated today or yesterday. Reply with only the message so I can copy and forward it.${headlines(items, 12)}`;
}

export function suggestions(p) {
  return [
    `What does the latest RBI or Fed move mean for ${p.company}?`,
    `Which of my competitors is gaining ground right now, and why?`,
    `What should I raise at my next leadership meeting?`,
    `Which leadership changes or deals in ${p.industry} this month matter most to me?`,
    `Which AI shifts in ${p.industry} should I act on this quarter?`,
    `What are the biggest risks to ${p.company} over the next 6 months?`
  ];
}

export function personBrief(p, who, d) {
  return `${header(p, d)}

Task: What has ${who} been up to recently?
Search the web, including news, interviews, company announcements and their public LinkedIn activity if your search can reach it.
Cover the last 90 days: role changes, deals, investments, hires, public statements, posts or interviews, and the themes they keep returning to.
Then tell me: what this signals about their company's direction, how it could affect ${p.company}, and one good reason or angle for me to reach out to them, if any.
If there are several people with this name, say which one you mean and why. Stick to their professional life.`;
}

export function keyPeople(p, d) {
  return `${header(p, d)}

Task: Who are the 8 most relevant people for me to follow in my field right now?
Include: leaders of my competitors (${p.competitors.join(", ") || "identify them"}), leaders at key clients or partners, regulators or industry body heads in ${p.industry}, and rising founders who could disrupt us.
Check that each person is in that role today.
For each: one line on why they matter to me.
Then on the last line, give the list again in exactly this format so I can paste it into my app:
PEOPLE: Name (Company), Name (Company), Name (Company)`;
}

export function nextMoves(p, items, d) {
  return `${header(p, d)}

Task: Based on what moved this week, give me my 5 next moves as ${p.role || role(p.lensRole).full} of ${p.company}.
Each move: one bold line saying what to do, then one line on the development that triggers it (with source and date), then who in my team should own it.
Rank by impact and urgency. No generic advice: every move must tie to something that actually happened.${headlines(items, 14)}`;
}

export function earnings(p, rows, d) {
  const lines = rows.map(r => `- ${r.name}: ${r.text}`).join("\n");
  return `${header(p, d)}

Task: Explain the latest quarterly results below for me.
Figures from Yahoo Finance, latest reported quarter:
${lines}

Check them against the companies' own filings or results releases and correct anything that differs.
Then: who is winning and why, the margin story, what management said about the next quarter, and what this means for ${p.company}. End with 3 actions for me.`;
}

export function regionBrief(p, name, items, d) {
  return `${header(p, d)}

Task: Brief me on ${name} right now: the economy, markets, policy and politics, and the biggest business stories.
Then: what it means for ${p.company} (demand, costs, competition, regulation, talent), and whether it is a market to grow in, hold, or watch. End with 3 actions.${headlines(items, 12)}`;
}

export function ratesBrief(p, lines, d) {
  return `${header(p, d)}

Task: Explain what today's central bank rates mean for me.
Current policy rates (checked against each bank's own release):
${lines.map(l => `- ${l}`).join("\n")}

Verify each rate is still current and check for any decision since. Then cover: where rates are heading next (with market expectations and dates), what that means for borrowing costs, the rupee and demand in my industry, and 3 concrete actions for ${p.company} on financing, pricing and hedging.`;
}

export function dealsBrief(p, items, d) {
  return `${header(p, d)}

Task: Pick the 5 deals from this week that matter most to me and explain each: who bought what, for how much, at what valuation multiple if reported, and why.
Then: what the pattern says about where money is flowing in ${p.industry}, whether ${p.company} is a likely buyer, target or partner, and 3 moves I should consider.${headlines(items, 16)}`;
}

export function expansionBrief(p, items, d) {
  return `${header(p, d)}

Task: Using this fortnight's expansions, GCC launches and new facilities, tell me where companies like ${p.company} are setting up and why (talent, cost, incentives, clients).
Compare the top 3 Indian cities and 2 overseas locations for us on talent pool, cost, state incentives and client proximity, with sources. Recommend where we should expand next and what to check before committing.${headlines(items, 16)}`;
}

export function labBrief(p, b, s, r, name, d) {
  const f = v => Math.round(v * 10) / 10;
  return `${header(p, d)}

Task: Stress-test my business against this scenario: "${name}".
Shock: rupee ${s.fx >= 0 ? "weakens" : "strengthens"} ${Math.abs(s.fx)}%, oil ${s.oil >= 0 ? "+" : ""}${s.oil}%, interest rates ${s.bp >= 0 ? "+" : ""}${s.bp} bp, demand ${s.demand >= 0 ? "+" : ""}${s.demand}%, extra wage rise ${s.wage}%.
My rough numbers: revenue ₹${b.revenue} crore, EBITDA margin ${b.margin}%, ${b.usdShare}% of revenue in foreign currency; salaries ${b.people}% of costs, imported costs ${b.imported}%, energy and freight ${b.energy}%; ${b.variable}% of costs scale with volume; borrowings ₹${b.debt} crore, ${b.floating}% floating.
My simple model says: EBITDA changes by ₹${f(r.ebitdaNew - r.ebitda)} crore, margin moves from ${f(r.margin)}% to ${f(r.marginNew)}%, extra interest ₹${f(r.interest)} crore.

1) How likely is this scenario in the next 6 to 12 months, based on current forecasts (with sources)?
2) What does my simple model miss (second-order effects on clients, competitors, pricing power)?
3) Give me a hedging and response playbook: what to do now, and the trigger points to act on.`;
}

export function costBrief(p, c, d) {
  const rows = c ? c.teamIndex.rows.map(r => `${r.c} ${r.v}`).join(", ") : "";
  const cities = c ? c.cities.map(x => `${x.c} (rent ${x.rent || "n/a"}, leasing share ${x.lease ?? "n/a"}%, FY27 pay rise ${x.payRise ?? "n/a"}%)`).join("; ") : "";
  return `${header(p, d)}

Task: Help me decide where to build or grow a team for ${p.company}.
Reference data (Zinnov team cost index, US = 100): ${rows}.
Indian cities: ${cities}.
Check these against the latest reports and update anything stale. Then compare the best 3 locations for us on fully loaded cost, talent depth for our roles, attrition, time zone, incentives and risk. Recommend one, with a phased plan and the numbers I should validate first.`;
}

export function reportBrief(p, name, text, d) {
  return `${header(p, d)}

Task: Turn this data into a crisp ${name} for ${p.company}, written for senior readers.
Structure: a 3-line summary at the top, then sections with clear headings, each ending with "So what for us". Close with decisions needed and owners.
Verify every figure against its source before using it and flag anything you cannot confirm.

DATA (from Dossier, ${today(d)}):
${text}`;
}

// Competitor Watch: grouped headlines and share moves for the reader's chosen rivals.
export function watchBrief(p, groups, moves, days, d) {
  const lines = groups.filter(g => g.items.length).map(g => `${g.name}:\n${g.items.slice(0, 8).map(i => `- [${i.company}] ${i.title} (${i.source}, ${i.when})`).join("\n")}`).join("\n\n");
  const mv = moves.length ? `\n\nShare moves over the last ${days} days: ${moves.map(m => `${m.name} ${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(1)}%`).join("; ")}.` : "";
  return `${header(p, d)}

Task: Write my competitor briefing for the last ${days} days. Cover new products, services and marketing, mergers and acquisitions, technical capabilities, innovation in AI and automation, leadership changes, and share market reaction.
Open with the 3 moves that matter most to ${p.company} and why. Then one short section per topic. Flag any rival that is now a bigger threat, any opening for us, and 3 things I should do this month. Check each headline against its source before relying on it, and say plainly where a rival had no verified news.

Verified headlines Dossier found:
${lines || "(none found)"}${mv}`;
}

export function watchList(p, d) {
  return `${header(p, d)}

Task: List up to 20 of the most relevant competitors to ${p.company} (${p.industry}), most important first, including the main global players and the strongest ones in ${p.country}.
Reply with ONE line per company in exactly this format, and nothing else:
Name | website domain | Yahoo Finance ticker
Leave the ticker empty for private companies, e.g. "Tentamus | tentamus.com |". Use the name the press uses (e.g. "Charles River Laboratories", not "CRL").`;
}

export function rivalBrief(p, rival, days, d) {
  return `${header(p, d)}

Task: What has ${rival} done in the last ${days} days? Search news, their own website and press releases, stock exchange filings and their official LinkedIn page.
Cover new products, services and marketing, mergers and acquisitions, new technical capabilities, AI and automation, leadership changes, and how their shares reacted if they are listed.
Then tell me what it means for ${p.company}: threat, opening, or nothing to act on. If you find nothing verified for the period, say so plainly rather than filling the gap.`;
}
