import test from "node:test";
import assert from "node:assert/strict";
import { sameStory, clusterItems } from "../assets/cluster.js";

const JB = [
  "Julius Baer appoints Aditya Mishra as designated CEO effective March 1, 2027",
  "Julius Baer India Names Aditya Mishra CEO From March 2027",
  "Julius Baer appoints Aditya Mishra as Market Head and designated Chief Executive Officer of Julius Baer Indi..",
  "Julius Baer appoints Aditya Mishra as Market Head and designated CEO of India business"
];

test("the same appointment from four outlets is one story", () => {
  for (const t of JB.slice(1)) assert.ok(sameStory(JB[0], t), t);
  const items = JB.map((title, i) => ({ title, source: "S" + i, link: "https://x/" + i }));
  const out = clusterItems([{ title: "NTPC Green Energy appoints Sarit Maheshwari as Managing Director", source: "ET" }, ...items]);
  assert.equal(out.length, 2);
  assert.equal(out[1].more.length, 3);
});

test("different stories about one company stay apart", () => {
  assert.equal(sameStory("Eurofins Q3 revenue rises 6%", "Eurofins acquires food testing lab in Pune"), false);
  assert.equal(sameStory("SGS appoints new CFO", "SGS opens laboratory in Chennai"), false);
  assert.equal(sameStory("NTPC Green Energy appoints Sarit Maheshwari as MD", "Julius Baer India names Aditya Mishra CEO"), false);
  assert.equal(sameStory("Godrej Consumer names new CFO", "Air India names new CFO"), false);
});
