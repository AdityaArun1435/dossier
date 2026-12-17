import test from "node:test";
import assert from "node:assert/strict";
import { normalise, setupPrompt, summary, bets, SAMPLE } from "../assets/profile.js";
import { searches } from "../assets/desks.js";
import * as L from "../assets/learn.js";

const base = { ...SAMPLE, sample: false };

test("setup prompt has the AI guess what the reader is working on, for a one-word confirm, before the card", () => {
  const s = setupPrompt();
  assert.ok(s.indexOf("it looks like you're working on") < s.indexOf('"name"'));
  assert.ok(s.includes("Reply ok, or tell me what to change") && s.includes("Don't ask me open questions"));
  for (const k of ["priorities", "avoid"]) assert.ok(s.includes(`"${k}"`), k);
});

test("priorities: card objects and typed lines both become projects", () => {
  const p = normalise({ ...base, priorities: [{ name: "Hyderabad discovery lab", rivals: ["Syngene", "Sai Life Sciences"], keywords: ["discovery chemistry"] }, "Food testing | Equinox Labs | food testing India", "Hiring plan", "", "Hyderabad discovery lab | X | y"] });
  const b = bets(p);
  assert.equal(b.length, 3);
  assert.deepEqual(b[0], { name: "Hyderabad discovery lab", rivals: ["Syngene", "Sai Life Sciences"], words: ["discovery chemistry"] });
  assert.deepEqual(b[2], { name: "Hiring plan", rivals: [], words: [] });
  assert.ok(summary(p).includes("Working on now: Hyderabad discovery lab (up against Syngene, Sai Life Sciences)"));
  assert.deepEqual(normalise({ ...base, priorities: p.priorities.join("\n") }).priorities, p.priorities);
});

test("projects get their own Your Industry sections and their rivals feed leadership searches", () => {
  const p = normalise({ ...base, priorities: ["Hyderabad discovery lab | Syngene | discovery chemistry"] });
  const ind = searches("industry", p);
  assert.equal(ind[0].label, "Hyderabad discovery lab");
  assert.ok(ind.some(s => s.label === "Hyderabad discovery lab" && s.q.includes('"Syngene"')));
  assert.ok(searches("people", p).some(s => (s.names || []).includes("Syngene")));
  assert.equal(searches("industry", normalise(base))[0].label, "Sector news");
});

test("leave-out list matches whole words only", () => {
  assert.ok(L.avoided("India win the cricket series", ["cricket"]));
  assert.ok(!L.avoided("Crickets in the lab", ["cricket"]));
  assert.ok(!L.avoided("anything", []));
});

test("learning: hides sink a followed name, opens suggest new names, undo reverses a hide", () => {
  const p = normalise({ ...base, sector_keywords: ["robotics"], people: ["Sunil Mathur (Siemens Ltd)"] });
  const terms = L.followed(p, ["ABB India"]);
  assert.ok(terms.some(t => t.term === "Sunil Mathur" && t.where === "people"));
  let sig = L.empty();
  for (let i = 0; i < 3; i++) sig = L.record(sig, "hide", `Robotics stocks slide, day ${i}`, "Sector news", terms);
  assert.ok(L.demoted(sig, "Robotics startup raises funds", terms));
  assert.equal(L.suggestions(sig, terms, p).drop[0].term, "robotics");
  sig = L.record(sig, "unhide", "Robotics again", "Sector news", terms);
  assert.ok(!L.demoted(sig, "Robotics startup raises funds", terms));
  for (let i = 0; i < 3; i++) sig = L.record(sig, "open", `Why Syngene International is hiring ${i} chemists`, "Hyderabad lab", terms);
  assert.equal(L.sectionScore(sig, "Hyderabad lab"), 3);
  assert.ok(L.sectionScore(sig, "Sector news") < 0);
  assert.deepEqual(L.suggestions(sig, terms, p).add.map(a => a.term), ["Syngene International"]);
  sig = L.dismiss(sig, "add:Syngene International");
  assert.equal(L.suggestions(sig, terms, p).add.length, 0);
});

test("names: picks multi-word names and acronyms, skips sentence starts and stop words", () => {
  assert.deepEqual(L.names("Eurofins buys Sai Life Sciences stake as USFDA clears site - Mint"), ["Sai Life Sciences", "USFDA"]);
});
