import test from "node:test";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
import assert from "node:assert/strict";
import { parseRss, googleNewsUrl, cleanQuery, decode } from "../lib/rss.js";
import { shape, shapeHistory } from "../api/quotes.js";
import { parseCard, normalise, missing, SAMPLE, setupPrompt, summary } from "../assets/profile.js";
import { target, PROVIDERS, MAX_URL } from "../assets/providers.js";
import { searches, DESKS } from "../assets/desks.js";
import * as P from "../assets/prompts.js";
import { RSS, CHART } from "./fixtures.js";

test("rss: parses, strips source suffix, dedupes, drops non-https, sorts newest first", () => {
  const items = parseRss(RSS);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "RBI holds repo rate at 6%");
  assert.equal(items[0].source, "Mint");
  assert.equal(items[1].title, "TCS wins & signs $1B deal with UK insurer");
  assert.ok(items.every(i => i.link.startsWith("https://")));
});
test("rss: url and query hygiene", () => {
  assert.match(googleNewsUrl("TCS", 99), /when%3A90d/);
  assert.equal(cleanQuery("a\u0000  b"), "a b");
  assert.equal(cleanQuery("x".repeat(500)).length, 300);
  assert.equal(decode("<b>A</b> &amp; B &#39;c&#x27;"), "A & B 'c'");
});
test("quotes: shape computes change from last two closes", () => {
  const q = shape("^NSEI", CHART);
  assert.equal(q.price, 24500); assert.equal(q.prev, 24300);
  assert.ok(Math.abs(q.pct - (200 / 24300) * 100) < 1e-9);
  assert.equal(q.spark.length, 4);
  assert.equal(shape("X", {}).error, "no data");
});
test("profile: parses AI reply with code fences and prose", () => {
  const reply = "Here you go:\n```json\n" + JSON.stringify({ ...SAMPLE, sample: undefined, competitors: "A, B", stock_tickers: ["TCS.NS", "bad ticker!"] }, null, 2) + "\n```\nLet me know!";
  const p = parseCard(reply);
  assert.deepEqual(p.competitors, ["A", "B"]);
  assert.deepEqual(p.stock_tickers, ["TCS.NS"]);
  assert.equal(p.city, "Chennai");
});
test("profile: clear errors for missing or broken cards", () => {
  assert.throws(() => parseCard("no json here"), /couldn't find/);
  assert.throws(() => parseCard("{bad json"), /couldn't find|damaged/);
  assert.throws(() => parseCard('{"name":"A"}'), /missing: role, company, industry, city/);
  assert.deepEqual(missing(normalise({})), ["name", "role", "company", "industry", "city"]);
});
test("profile: setup prompt asks for every field", () => {
  const s = setupPrompt();
  for (const k of ["name", "role", "company", "industry", "competitors", "people", "city", "stock_tickers", "focus"]) assert.ok(s.includes(`"${k}"`), k);
});
test("providers: prefill where supported, home + copy where not or too long", () => {
  assert.equal(target("chatgpt", "hi").href, "https://chatgpt.com/?q=hi");
  assert.equal(target("claude", "a b").href, "https://claude.ai/new?q=a%20b");
  const g = target("gemini", "hi"); assert.equal(g.prefilled, false); assert.equal(g.href, "https://gemini.google.com/app");
  const long = target("chatgpt", "x".repeat(MAX_URL)); assert.equal(long.prefilled, false);
  assert.equal(PROVIDERS.length, 5);
});
test("desks: every desk produces searches from a profile", () => {
  const p = normalise(SAMPLE);
  for (const d of DESKS) {
    const s = searches(d.id, p);
    if (d.id === "rivals") { assert.equal(s.length, 0); continue; } // searched by Competitor Watch
    assert.ok(s.length > 0, d.id);
    s.forEach(x => { assert.ok(x.q && x.days && x.label, d.id); assert.ok(x.q.length < 300); });
  }
  assert.equal(DESKS.length, 6);
  // Old desk names still work and point at the new desks.
  assert.deepEqual(searches("india", p), searches("economy", p));
  assert.ok(searches("industry", p).some(x => x.label === "Deals & funding"));
});
test("prompts: personalised, sourced, sized under URL limit for quick brief", () => {
  const p = normalise(SAMPLE);
  const items = Array.from({ length: 12 }, (_, i) => ({ title: `Headline number ${i} about something important`, source: "Mint", when: "2 hr ago" }));
  const b = P.brief(p, items, "quick", [], new Date("2026-12-08"));
  assert.ok(b.includes(p.company) && b.includes("Sources") && b.includes("8 December 2026"));
  assert.ok(target("chatgpt", b).prefilled, `brief url length ${target("chatgpt", b).href.length}`);
  assert.ok(P.brief(p, items, "deep").includes("Rival scorecard"));
  assert.ok(b.includes("do not brief me on my own company") && !b.includes("For you:"));
  assert.ok(P.prep(p, "Ashok Leyland", "Partnership", "").includes("Five sharp questions"));
  assert.ok(P.group(items).includes("1,300 characters"));
  assert.ok(!P.group(items).includes(p.company), "group brief stays general");
  assert.ok(summary(p).includes("Competitors:"));
  assert.equal(P.suggestions(p).length, 6);
});
import { parsePeople } from "../assets/profile.js";
import { person } from "../assets/desks.js";
test("people: parse AI list, keep commas inside brackets, build person searches", () => {
  const reply = "1. **Radhika Gupta** — CEO\n...\nPEOPLE: Radhika Gupta (Edelweiss AMC), Nikhil Kamath (Zerodha, True Beacon), Falguni Nayar (Nykaa)";
  assert.deepEqual(parsePeople(reply), ["Radhika Gupta (Edelweiss AMC)", "Nikhil Kamath (Zerodha, True Beacon)", "Falguni Nayar (Nykaa)"]);
  assert.deepEqual(person("Nikhil Kamath (Zerodha, True Beacon)"), { name: "Nikhil Kamath", org: "Zerodha, True Beacon" });
  const p = normalise({ ...SAMPLE, people: "A B (X Ltd), C D" });
  const s = searches("people", p);
  // No list to keep: the desk follows India's and the world's leaders, the industry and the rivals automatically.
  assert.ok(!s.some(x => x.must === "anyperson") && !s.some(x => x.person));
  assert.ok(s.some(x => /Modi/.test(x.q)) && s.some(x => /Altman/.test(x.q)));
  assert.ok(keep("anyperson", "Ravi Menon named chairman of Acme Industries", "", [], { names: ["Asha Rao", "Ravi Menon"] }));
  assert.ok(!keep("anyperson", "Acme names new chairman", "", [], { names: ["Asha Rao", "Ravi Menon"] }));
  assert.ok(s.some(x => /appointed/.test(x.q)) && !s.some(x => /acquires/.test(x.q)), "deals live in the industry desk, not here");
  assert.ok(P.personBrief(p, "A B (X Ltd)").includes("LinkedIn"));
  assert.ok(P.keyPeople(p).includes("PEOPLE:"));
});

import { keep, dealValue } from "../assets/desks.js";
test("moves: headline filters keep real moves and drop noise", () => {
  assert.ok(keep("move", "Infosys appoints new CFO as Jayesh Sanghrajka exits", "Infosys"));
  assert.ok(!keep("move", "PepsiCo appoints Jyotsna Kaur as brand lead", "Infosys"));
  assert.ok(!keep("move", "Infosys Limited (INFY) Stock Price, News, Quote & History", "Infosys"));
  assert.ok(keep("move", "Siemens Ltd to acquire stake in startup", "Siemens Ltd"));
  assert.ok(keep("lead", "Brisk Technovision appoints Rajesh Dharira as Managing Director"));
  assert.ok(!keep("deal", "Manish Chandra Gupta Named Head of Talent Acquisition at Siemens Energy India"));
  assert.ok(keep("deal", "Sage Acquires Texas IT Lifecycle Firm"));
  assert.ok(!keep("fund", "LG Energy Cyberattack Raises Risks After Production Stoppage"));
  assert.ok(keep("fund", "Fintech firm raises ₹200 crore"));
  assert.ok(keep("fund", "Zepto raises $450 million in Series G funding"));
  assert.ok(keep(undefined, "anything"));
  assert.ok(keep("move", "Infosys enters strategic partnership with TITAN Group for AI-led digital transformation", "Infosys"));
  assert.ok(!keep("move", "Infosys Share Price Gains Nearly 7% in Three Sessions", "Infosys"));
  assert.ok(keep("lead", "Accenture Removes Americas CEO John Walsh"));
  assert.ok(!keep("deal", "List of 21 Acquisitions by TCS (Dec 2026)"));
  assert.ok(!keep("lead", "OnePlus Pad Go 2r Launching in India on December 9"));
});

import { frontMix } from "../assets/roles.js";
import { shapeFund } from "../api/fundamentals.js";
test("roles: one general view for everyone, framed by the person's own title", () => {
  assert.equal(normalise({ ...SAMPLE, lensRole: "cto" }).lensRole, "team");
  assert.equal(normalise({ ...SAMPLE, role: "CFO" }).lensRole, "team");
  assert.deepEqual(frontMix("md"), frontMix("cfo"));
  const brief = P.brief(normalise({ ...SAMPLE, role: "Managing Director" }), []);
  assert.ok(brief.includes("the Managing Director of"));
  assert.ok(!brief.includes("Chief Financial Officer"));
});
test("fundamentals: shape normalises Yahoo timeseries", () => {
  const j = { timeseries: { result: [
    { meta: { type: ["quarterlyOperatingRevenue"] }, quarterlyOperatingRevenue: [{ asOfDate: "2026-06-30", currencyCode: "USD", reportedValue: { raw: 100 } }, { asOfDate: "2026-09-30", currencyCode: "USD", reportedValue: { raw: 120 } }] },
    { meta: { type: ["quarterlyNormalizedEBITDA"] }, quarterlyNormalizedEBITDA: [{ asOfDate: "2026-09-30", reportedValue: { raw: 30 } }] },
    { meta: { type: ["quarterlyTotalRevenue"] } } ] } };
  const f = shapeFund("X", j);
  assert.equal(f.history[0].date, "2026-09-30"); assert.equal(f.history[0].revenue, 120); assert.equal(f.history[0].ebitda, 30);
  assert.equal(f.currency, "USD"); assert.equal(shapeFund("Y", {}).error, "no data");
});
import { BASE, run, PRESETS } from "../assets/lab.js";
test("lab: no shock means no change; rupee fall helps an exporter", () => {
  const z = run(BASE, { fx: 0, oil: 0, bp: 0, demand: 0, wage: 0 });
  assert.ok(Math.abs(z.profitChange) < 1e-9 && Math.abs(z.marginNew - BASE.margin) < 1e-9);
  const inr = run(BASE, { fx: 10, oil: 0, bp: 0, demand: 0, wage: 0 });
  assert.ok(Math.abs(inr.revNew - 515) < 1e-9);
  assert.ok(inr.profitChange > 0);
  const debtOnly = run(BASE, { fx: 0, oil: 0, bp: 100, demand: 0, wage: 0 });
  assert.ok(Math.abs(debtOnly.interest - 0.9) < 1e-9);
  const sum = inr.lines.reduce((a, l) => a + l[1], 0);
  assert.ok(Math.abs(sum - inr.profitChange) < 1e-9, "lines add up");
  assert.equal(PRESETS.length, 5);
});

test("talent filter and deal sizes on real headlines", () => {
  assert.ok(keep("talent", "HSBC Restructuring in Pune: Bank Phasing Out GCC Finance Roles"));
  assert.ok(!keep("talent", "24% return in 1 year: This small-cap fund beats the category's 3 largest schemes"));
  assert.ok(keep("talent", "US Department of Labor launches PERM audit amid Indian green card delays"));
  const v = dealValue("Fortis Healthcare to Acquire Gleneagles India in INR 2,182 Cr Deal", { INR: 92.5 });
  assert.ok(Math.abs(v - 21820000000 / 92.5) < 1);
});

import { trust } from "../lib/trusted.js";
import { ambiguous, nameQuery } from "../assets/desks.js";
test("trust: only established publishers and official sources", () => {
  assert.equal(trust("https://economictimes.indiatimes.com"), "trusted");
  assert.equal(trust("https://auto.economictimes.indiatimes.com"), "trusted");
  assert.equal(trust("https://www.reuters.com"), "trusted");
  assert.equal(trust("https://www.instagram.com"), null);
  assert.equal(trust("https://theopenpress.in"), null);
  assert.equal(trust("https://www.prnewswire.com"), "release");
  const xml = '<rss><item><title>Influencer posts a reel today - Instagram</title><link>https://x.com/a</link><source url="https://www.instagram.com">Instagram</source></item><item><title>RBI holds repo rate steady - Mint</title><link>https://x.com/b</link><source url="https://www.livemint.com">Mint</source></item></rss>';
  assert.deepEqual(parseRss(xml, 10, { trustedOnly: true }).map(i => i.title), ["RBI holds repo rate steady"]);
  assert.equal(parseRss(xml, 10).length, 2);
});
test("names: short or acronym names get industry context and must appear in the headline", () => {
  const p = normalise({ ...SAMPLE, company: "SGS", industry: "Pharmaceuticals", sector_keywords: [] });
  assert.ok(ambiguous("SGS") && ambiguous("ABB Ltd") && !ambiguous("Infosys") && !ambiguous("Tata Motors"));
  assert.equal(nameQuery("SGS", p), '"SGS" Pharmaceuticals');
  assert.equal(nameQuery("Infosys", p), '"Infosys"');
  assert.ok(keep("name", "SGS Pharma posts record quarter", "SGS"));
  assert.ok(!keep("name", "State launches sgs welfare scheme", "SGS"));
  assert.ok(!keep("name", "Siemens expands Pune plant", "Infosys Ltd"));
});

test("trust: official company sites and government domains", () => {
  assert.equal(trust("https://www.infosys.com", ["infosys"]), "official");
  assert.equal(trust("https://blog.tatamotors.com", ["tatamotors"]), "official");
  assert.equal(trust("https://randomblog.com", ["infosys"]), null);
  assert.equal(trust("https://www.meity.gov.in"), "trusted");
  assert.equal(trust("https://tn.nic.in"), "trusted");
});

test("names: a short first word needs the full name", () => {
  assert.ok(keep("name", "SGS Pharma posts record quarter", "SGS Pharma Pvt Ltd"));
  assert.ok(!keep("name", "Nomura initiates coverage on Syrma SGS with Buy", "SGS Pharma Pvt Ltd"));
  assert.ok(!keep("name", "Viasat to deliver satellite ground station services", "SGS Pharma"));
});

test("ask: random questions get a plain answer; business ones keep headlines", () => {
  const p = normalise(SAMPLE), items = [{ title: "RBI hikes repo rate", source: "Mint" }];
  const food = P.ask(p, "What's a good biryani place in Chennai?", items);
  assert.ok(food.includes("just answer it normally") && !food.includes("RBI hikes repo rate"));
  const biz = P.ask(p, "How does the rate hike affect our margins?", items);
  assert.ok(biz.includes("RBI hikes repo rate"));
});

import { nameIn, nameSearches } from "../assets/desks.js";
test("ALS the company is not ALS the disease", () => {
  const ctx = ["testing", "inspection", "laboratory"];
  assert.ok(!nameIn("Coya Therapeutics to Present Novel Four-Biomarker Strategy in the ALSTARS Trial at the 37th International Symposium on ALS/MND", "ALS", ctx));
  assert.ok(!nameIn("First human trial of brain-computer interface for ALS", "ALS", ctx));
  assert.ok(nameIn("ALS Limited Reports 110% Rise in Net Profit and Declares 23.3 Cent Interim Dividend", "ALS", ctx));
  assert.ok(nameIn("ALS opens new testing laboratory in Perth", "ALS", ctx));
  assert.ok(!nameIn("India tests 1,000-km-range loitering munition", "ALS", ctx));
  assert.ok(!nameIn("Experts also warn on drone warfare", "ALS", ctx));
  assert.ok(!keep("name", "ALS Ltd. ADR Company & People | ALSYY", "ALS", ctx));
  assert.ok(nameIn("Intertek wins major inspection contract", "Intertek", ctx));
  assert.equal(nameSearches("ALS", { industry: "testing" })[0].includes('"ALS Limited"'), true);
  assert.equal(trust("https://alsnewstoday.com", ["als"]), null);
  assert.equal(trust("https://www.alsglobal.com", ["als"]), "official");
  assert.equal(trust("https://www.afr.com", []), "trusted");
});
test("quote pages are dropped, real rival news kept", () => {
  for (const t of ["Intertek Group PLC (IT1.HM) balance sheet", "Intertek Group PLC (IT1.HM) Options Chain - Yahoo Finance", "SGS SA (0QMI.L) Seasonal Returns Chart - Yahoo Finance", "Eurofins Scientific SE (ERF.PA) Stock Price, News, Quote & History"])
    assert.ok(!keep("name", t, t.split(" ")[0]), t);
  assert.ok(keep("name", "Brussels Gives Green Light to EQT's Acquisition of Intertek", "Intertek"));
  assert.ok(keep("name", "Eurofins Scientific: Director/PDMR Shareholding", "Eurofins Scientific"));
});
import { guard, offTopic } from "../assets/desks.js";
test("relevance guard works for any company, rival and person", () => {
  const lab = guard({ industry: "Testing, inspection and certification", sector_keywords: ["laboratory testing"], company: "ALS", company_full: "ALS Limited", name_clashes: ["motor neurone disease", "amyotrophic"] });
  assert.ok(!keep("name", "New hope for motor neurone disease sufferers", "ALS", lab.ctx, lab));
  assert.ok(keep("name", "ALS Limited lifts guidance after strong half", "ALS", lab.ctx, lab));
  // One-word names that are also everyday words
  const oil = guard({ industry: "Oil and gas", sector_keywords: ["refining"], company: "Shell" });
  assert.ok(!keep("name", "Shell shocked: India collapse in second Test as wickets tumble", "Shell", oil.ctx, oil));
  assert.ok(keep("name", "Shell to sell stake in Nigerian onshore unit", "Shell", oil.ctx, oil));
  const hosp = guard({ industry: "Healthcare", sector_keywords: ["hospitals"], company: "Apollo Hospitals" });
  assert.ok(keep("name", "Apollo Hospitals starts clinical trial for cancer therapy", "Apollo Hospitals", hosp.ctx, hosp));
  // Distinctive multi-word names are not over-filtered
  assert.ok(keep("name", "Eurofins Scientific expands clinical trial testing services", "Eurofins Scientific", lab.ctx, lab));
  // People: wrong person with the same name is dropped
  const g = { ...lab, org: "SGS" };
  assert.ok(!keep("person", "Rahul Sharma hits century as India win", "Rahul Sharma", lab.ctx, g));
  assert.ok(keep("person", "SGS names Rahul Sharma as India head", "Rahul Sharma", lab.ctx, g));
  // Industry desk drops films and sport for a lab company
  assert.ok(!keep("topic", "Lab testing drama film tops box office", "", [], lab));
  assert.ok(offTopic("IPL auction: teams spend big", {}));
});

import * as WT from "../assets/watch.js";
import { guard as G2, nameIn as NI } from "../assets/desks.js";
test("competitor watch: list parsing, categories, matching, import link", () => {
  const ai = `Here are your rivals:\n1. Eurofins | www.eurofins.com | ERF.PA\n2. Tentamus | https://tentamus.com/ |\n3. Thermo Fisher Scientific / PPD | thermofisher.com | TMO\nSources: example.com`;
  const l = WT.parseWatch(ai);
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { name: "Eurofins", site: "eurofins.com", ticker: "ERF.PA" });
  assert.equal(l[1].ticker, "");
  assert.deepEqual(WT.names(l[2]), ["Thermo Fisher Scientific", "PPD"]);
  assert.equal(WT.parseWatch(Array.from({ length: 25 }, (_, i) => `Co${i} | co${i}.com |`).join("\n")).length, 20);
  assert.equal(WT.classify("Charles River to acquire Frontage bioanalysis unit for $470 million"), "deal");
  assert.equal(WT.classify("Catalent names Wetteny Joseph Group President"), "lead");
  assert.equal(WT.classify("TÜV SÜD certifies first physical AI tractor"), "ai");
  assert.equal(WT.classify("Curia expands fermentation capacity in León"), "launch");
  assert.equal(WT.classify("Eurofins shares hit a new record"), "market");
  // Two-word names need the full phrase
  assert.ok(!NI("King Charles opens new hospital wing", "Charles River Laboratories"));
  assert.ok(NI("Charles River prices $1B convertible notes", "Charles River Laboratories"));
  assert.ok(NI("Eurofins appoints new MD for Edinburgh lab", "Eurofins Scientific"));
  const g = G2({ industry: "Testing, inspection and certification", sector_keywords: ["laboratory testing"] });
  assert.ok(WT.belongs("PPD wins large clinical trial contract", l[2], g));
  assert.ok(!WT.belongs("Vatican Curia reform announced", { name: "Curia Global" }, g));
  const link = WT.importLink("https://x.app", l, "ALQ.AX");
  const back = WT.readImport(new URL(link).hash);
  assert.equal(back.list.length, 3); assert.equal(back.own, "ALQ.AX");
  assert.equal(WT.readImport("#front"), null);
  assert.ok(Math.abs(WT.move({ price: 110, spark: [100, 105, 110] }, 30) - 10) < 1e-9);
});
test("watch: a name-only rival survives a save and a shared link", () => {
  const l = WT.parseWatch("CEBIPHAR\nEurofins | eurofins.com | ERF.PA");
  assert.equal(WT.parseWatch(WT.watchText(l)).length, 2);
  assert.equal(WT.readImport(new URL(WT.importLink("https://x.app", l, "")).hash).list.length, 2);
});
test("watch: junk dropped, relevance tied to the reader's field, clean titles", () => {
  const f = WT.fieldWords({ industry: "Testing, inspection and certification", sector_keywords: ["laboratory testing"] });
  assert.ok(!keep("topic", "Thermo Fisher’s CEO Sold $7 Million of Stock. Should Investors Worry?", "", [], {}));
  assert.ok(!keep("topic", "Thermo Fisher Scientific to Participate in UBS 2026 CEO Call Series on November 19, 2026", "", [], {}));
  assert.ok(keep("topic", "SGS to acquire Deibel Laboratories", "", [], {}));
  const t = "Charles River to acquire Frontage bioanalysis unit for $470 million";
  const r = WT.rate(t, WT.classify(t), f, ["Charles River Laboratories"]);
  assert.ok(r.score >= 8); assert.equal(r.why, "Deal · bioanalysis");
  assert.equal(WT.rate("Vimta Labs shares rise", "market", f, ["Vimta Labs"]).field, false);
  assert.equal(WT.classify("Catalent names Wetteny Joseph Group President"), "lead");
  assert.equal(WT.classify("Thermo Fisher CEO says tariffs bite"), "other");
  assert.equal(WT.cleanTitle("Intertek (LSE:ITRK) Trades Near EQT Offer - Simply Wall St"), "Intertek Trades Near EQT Offer");
});

test("stock detail: period high and low with dates, change over the range", () => {
  const j = { chart: { result: [{ meta: { regularMarketPrice: 110, currency: "EUR", longName: "Eurofins", fiftyTwoWeekHigh: 120, fiftyTwoWeekLow: 80 },
    timestamp: [1, 2, 3], indicators: { quote: [{ close: [100, 90, 110], high: [101, 95, 112], low: [99, 85, 108] }] } }] } };
  const d = shapeHistory("ERF.PA", "1y", j);
  assert.equal(d.high.v, 112); assert.equal(d.high.t, 3000);
  assert.equal(d.low.v, 85); assert.equal(d.low.t, 2000);
  assert.ok(Math.abs(d.change - 10) < 1e-9); assert.equal(d.yearHigh, 120); assert.equal(d.points.length, 3);
});

import { searches as S2, keep as K2, industryWords } from "../assets/desks.js";

test("industry desk: only headlines about the field, worldwide", () => {
  const p = { industry: "Testing, inspection and certification", sector_keywords: ["laboratory testing"], company: "ALS", country: "India", regions: [], people: [] };
  const ss = S2("industry", p);
  assert.ok(ss.some(s => !/India/.test(s.q)), "has global searches");
  assert.ok(ss.some(s => /India/.test(s.q)), "keeps one local search");
  const g = { field: industryWords(p), allow: {} };
  assert.equal(K2("field", "RBI hikes repo rate by 50 bp", "", [], g), false);
  assert.equal(K2("field", "Nuclear test sparks tension", "", [], g), false);
  assert.equal(K2("field", "Eurofins opens new lab in Bengaluru", "", [], g), true);
  assert.equal(K2("deal", "SGS to acquire Deibel Laboratories", "", [], g), true);
  assert.equal(K2("deal", "Reliance to acquire stake in telecom firm", "", [], g), false);
});
test("fundamentals: falls back to full years for half-yearly reporters", () => {
  const j = { timeseries: { result: [
    { meta: { type: ["annualTotalRevenue"] }, annualTotalRevenue: [{ asOfDate: "2025-03-31", currencyCode: "AUD", reportedValue: { raw: 3000 } }, { asOfDate: "2026-03-31", currencyCode: "AUD", reportedValue: { raw: 3320 } }] },
    { meta: { type: ["annualNetIncome"] }, annualNetIncome: [{ asOfDate: "2026-03-31", reportedValue: { raw: 318 } }] } ] } };
  const f = shapeFund("ALQ.AX", j);
  assert.equal(f.period, "year"); assert.equal(f.history[0].revenue, 3320); assert.equal(f.history[0].netIncome, 318); assert.equal(f.history.length, 2);
});
test("stock history: one day is measured from yesterday's close", () => {
  const j = { chart: { result: [{ meta: { regularMarketPrice: 105, chartPreviousClose: 100, currency: "INR" }, timestamp: [1, 2, 3], indicators: { quote: [{ close: [101, 103, 105] }] } }] } };
  const d = shapeHistory("X", "1d", j);
  assert.equal(d.base, 100); assert.equal(Math.round(d.change), 5);
  assert.equal(Math.round(shapeHistory("X", "1mo", j).change), 4);
});

import { trust as T2 } from "../lib/trusted.js";
import { ambiguous as AMB, industryQueries as IQ } from "../assets/desks.js";
test("sources: trade press is trusted, random blogs are not", () => {
  for (const u of ["https://www.fiercebiotech.com", "https://www.pharmtech.com", "https://www.biospace.com", "https://www.contractpharma.com", "https://www.foodsafetynews.com", "https://www.mining.com"]) assert.equal(T2(u), "trusted", u);
  assert.equal(T2("https://www.wisevoter.com"), null);
  assert.equal(T2("https://coinmarketcap.com"), null);
});
test("names: common-word companies need context; CRO search can't match crypto or sales chiefs", () => {
  assert.ok(AMB("Element")); assert.ok(AMB("Curia")); assert.ok(!AMB("Eurofins"));
  const qs = IQ({ industry: "Testing, inspection and certification", sector_keywords: [] }).join(" ");
  assert.ok(!/OR CRO\b/.test(qs));
});

test("rss: stories older than the window are dropped even if Google returns them", () => {
  const xml = `<rss><channel><item><title>Old news from the archive - Reuters</title><link>https://news.google.com/a</link><pubDate>Mon, 01 Mar 2021 10:00:00 GMT</pubDate><source url="https://www.reuters.com">Reuters</source></item><item><title>New story filed this morning - Reuters</title><link>https://news.google.com/b</link><pubDate>${new Date().toUTCString()}</pubDate><source url="https://www.reuters.com">Reuters</source></item></channel></rss>`;
  const items = parseRss(xml, 10, { trustedOnly: true, since: Date.now() - 30 * 864e5 });
  assert.deepEqual(items.map(i => i.title), ["New story filed this morning"]);
});

test("rss: picks by relevance, drops junk and clickbait, marks cut-off titles", async () => {
  const { tidyTitle, clickbait } = await import("../lib/rss.js");
  const item = (t, d) => `<item><title>${t} - Reuters</title><link>https://news.google.com/a/${encodeURIComponent(t)}</link><pubDate>${new Date(d).toUTCString()}</pubDate><source url="https://www.reuters.com">Reuters</source></item>`;
  const now = Date.now();
  const xml = `<rss><channel>${item("Bank of Japan raises rates to 1.5%", now - 864e5)}${item("Mitsubishi UFJ Financial Group (MUFG) Stock Price, News, Quote &amp; History", now)}${item("Leaders CLASH as Summit EXPLODES", now)}${item("Yen slips as traders wait", now - 3600e3)}${item("Old unrelated story", now - 2 * 864e5)}</channel></rss>`;
  const titles = parseRss(xml, 2).map(i => i.title);
  assert.deepEqual(titles, ["Yen slips as traders wait", "Bank of Japan raises rates to 1.5%"]);
  assert.equal(clickbait("RBI holds rates as SEBI and NSE watch GDP"), false);
  assert.equal(tidyTitle("Canadian PM Mark Carney said the US and Canada had made no progress in trade negotiations since his meeti", "The Times of India"), "Canadian PM Mark Carney said the US and Canada had made no progress in trade negotiations since his…");
  assert.equal(tidyTitle("Video | Envoy on oil sanctions"), "Envoy on oil sanctions");
  assert.equal(tidyTitle("US defers new tariffs By Reuters"), "US defers new tariffs");
});

test("search: listed companies get their website, private ones come through", async () => {
  const { merge } = await import("../api/search.js");
  const r = merge({ quotes: [{ quoteType: "EQUITY", symbol: "ITRK.L", longname: "Intertek Group plc", exchDisp: "London" }, { quoteType: "EQUITY", symbol: "IKTSF", longname: "Intertek Group plc" }, { quoteType: "MUTUALFUND", symbol: "X" }] },
    [{ name: "Intertek", domain: "intertek.com" }, { name: "Tentamus", domain: "tentamus.com" }]);
  assert.deepEqual(r, [{ name: "Intertek Group plc", symbol: "ITRK.L", exchange: "London", site: "intertek.com" }, { name: "Tentamus", symbol: "", exchange: "", site: "tentamus.com" }]);
});
test("companies file: every profile has a source and valid JSON", () => {
  const d = JSON.parse(require("fs").readFileSync("data/companies.json", "utf8"));
  assert.ok(d.companies.length >= 20 && d.companies.every(c => c.site && c.sources && c.sources.length));
});

test("rss: real business headlines survive the clickbait, live-blog and entity filters", async () => {
  const { clickbait, tidyTitle } = await import("../lib/rss.js");
  for (const t of ["TSMC and ASML shares rise as chip demand holds", "HSBC, KPMG named in probe", "BPCL, HPCL cut fuel prices", "NVIDIA tops $5 trillion as MSCI rebalances",
    "USFDA flags lapses at plant, CDSCO steps in", "AIIMS, ICMR launch trial", "IRCTC shares slump after GST shock", "UPDATE 2-TSMC beats estimates"]) assert.equal(clickbait(t), false, t);
  assert.equal(clickbait("Trump's Ukraine War Phone Call Explodes, Zelenskyy YELLS Back At POTUS With SHOCK Dare"), true);
  assert.equal(tidyTitle("Infosys raises FY27 revenue guidance after strong third quarter deal wins across Europe and US markets", "Reuters").endsWith("markets"), true);
  const item = t => `<item><title>${t} - Reuters</title><link>https://news.google.com/a/${encodeURIComponent(t)}</link><pubDate>${new Date().toUTCString()}</pubDate><source url="https://www.reuters.com">Reuters</source></item>`;
  const xml = `<rss><channel>${item("Stock Market Today LIVE: Sensex drops")}${item("Video | Sensex falls 300 points")}${item("Bad entity &#99999999; here")}${item("RBI holds rates")}</channel></rss>`;
  assert.deepEqual(parseRss(xml, 10).map(i => i.title).sort(), ["Bad entity here", "RBI holds rates"]);
});
test("img: internal addresses are refused, including tricks", async () => {
  const { publicHttps } = await import("../api/img.js");
  for (const u of ["https://localhost/", "https://LOCALHOST./", "https://foo.localhost/", "https://127.0.0.1.nip.io/", "https://localtest.me/", "https://10.0.0.1/", "https://[::1]/", "http://example.com/", "https://0x7f000001/"]) assert.equal(publicHttps(u), false, u);
  assert.equal(publicHttps("https://www.reuters.com/x.jpg"), true);
});
test("search: short domains don't attach to the wrong company; non-Latin names survive", async () => {
  const { merge } = await import("../api/search.js");
  const r = merge({ quotes: [{ quoteType: "EQUITY", symbol: "GMAB", longname: "Genmab A/S" }, { quoteType: "EQUITY", symbol: "7203.T", longname: "トヨタ自動車" }, { quoteType: "EQUITY", symbol: "6758.T", longname: "ソニーグループ" }] }, [{ name: "GE", domain: "ge.com" }]);
  assert.equal(r.find(x => x.symbol === "GMAB").site, "");
  assert.ok(r.some(x => x.symbol === "6758.T"));
});

test("headlines: section labels never leave a headline cut down to a label", async () => {
  const W = await import("../assets/watch.js");
  assert.equal(W.cleanTitle("Analysis | Why the Fed hiked again in December"), "Why the Fed hiked again in December");
  assert.equal(W.cleanTitle("Perspective | AI is coming for consultants - The Washington Post"), "AI is coming for consultants");
  assert.equal(W.cleanTitle("Tata Steel Q3 profit jumps | Business Standard"), "Tata Steel Q3 profit jumps");
  assert.equal(W.cleanTitle("Sensex falls 900 points - Mint"), "Sensex falls 900 points");
  // A tail with quotes, or longer than what's before it, is part of the headline.
  assert.equal(W.cleanTitle("Nvidia beats - 'Demand for AI chips is insatiable'"), "Nvidia beats - 'Demand for AI chips is insatiable'");
  for (const t of ["Review", "Analysis | ", "Opinion", "Q3 results"]) assert.equal(W.headlineOk(W.cleanTitle(t)), false, t);
});
test("rss: reviews are dropped, other labels stripped, and nothing shorter than a headline gets through", () => {
  const item = (t, i) => `<item><title>${t} - The Washington Post</title><link>https://www.washingtonpost.com/x/${i}</link><pubDate>${new Date().toUTCString()}</pubDate><source url="https://www.washingtonpost.com">The Washington Post</source></item>`;
  const xml = `<rss><channel>${["Review | ‘Wicked: For Good’ is a dazzling finale", "Analysis | Why the Fed hiked rates again", "Review", "Movie review: a slow, lovely heist", "Fed raises rates by a quarter point"].map(item).join("")}</channel></rss>`;
  const titles = parseRss(xml, 10).map(i => i.title);
  assert.deepEqual(titles.sort(), ["Fed raises rates by a quarter point", "Why the Fed hiked rates again"]);
});
