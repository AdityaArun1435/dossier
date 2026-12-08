import test from "node:test";
import assert from "node:assert/strict";
import { parseRss, googleNewsUrl, cleanQuery, decode } from "../lib/rss.js";
import { shape } from "../api/quotes.js";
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
  assert.match(googleNewsUrl("TCS", 99), /when%3A30d/);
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
  for (const k of ["name", "role", "company", "industry", "competitors", "city", "stock_tickers", "focus"]) assert.ok(s.includes(`"${k}"`), k);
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
    assert.ok(s.length > 0, d.id);
    s.forEach(x => { assert.ok(x.q && x.days && x.label, d.id); assert.ok(x.q.length < 300); });
  }
  assert.equal(searches("company", p)[0].q, `"${p.company}"`);
});
test("prompts: personalised, sourced, sized under URL limit for quick brief", () => {
  const p = normalise(SAMPLE);
  const items = Array.from({ length: 12 }, (_, i) => ({ title: `Headline number ${i} about something important`, source: "Mint", when: "2 hr ago" }));
  const b = P.brief(p, items, "quick", new Date("2026-12-08"));
  assert.ok(b.includes(p.company) && b.includes("Sources") && b.includes("8 December 2026"));
  assert.ok(target("chatgpt", b).prefilled, `brief url length ${target("chatgpt", b).href.length}`);
  assert.ok(P.brief(p, items, "deep").includes("Risks I should watch"));
  assert.ok(P.prep(p, "Ashok Leyland", "Partnership", "").includes("Five sharp questions"));
  assert.ok(P.group(items).includes("1,300 characters"));
  assert.ok(!P.group(items).includes(p.company), "group brief stays general");
  assert.ok(summary(p).includes("Competitors:"));
  assert.equal(P.suggestions(p).length, 5);
});
