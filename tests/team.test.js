import test from "node:test";
import assert from "node:assert/strict";
import { makeTeams, memoryStore, teamProfile } from "../lib/teams.js";

const setup = { name: "Arun Janakiraman", role: "MD", lensRole: "md", company: "ALS Limited", city: "Bengaluru", watch: [{ name: "Eurofins", site: "eurofins.com", ticker: "ERF.PA" }] };

test("team: create, join by link, everyone sees and edits the same setup", async () => {
  const T = makeTeams(memoryStore());
  const a = await T.create({ name: "ALS India Pharma", me: "Arun", profile: setup });
  assert.equal(a.team.profile.company, "ALS Limited");
  assert.ok(!("name" in a.team.profile) && !("lensRole" in a.team.profile), "personal fields stay on the phone");
  const info = await T.info({ code: a.team.invite });
  assert.deepEqual(info, { name: "ALS India Pharma", by: "Arun", count: 1, company: "ALS Limited" });
  const b = await T.join({ code: a.team.invite, me: "Priya" });
  assert.equal(b.team.members.length, 2);
  assert.equal(b.team.profile.watch[0].name, "Eurofins");
  // Priya adds a rival; Arun sees it.
  await T.save({ teamId: b.team.id, memberId: b.member.id, token: b.member.token, profile: { ...b.team.profile, watch: [...b.team.profile.watch, { name: "SGS" }] } });
  const seen = await T.get({ teamId: a.team.id, memberId: a.member.id, token: a.member.token });
  assert.equal(seen.team.profile.watch.length, 2);
  assert.equal(seen.team.updatedBy, "Priya");
});

test("team: wrong token, removed members and old links are refused", async () => {
  const T = makeTeams(memoryStore());
  const a = await T.create({ name: "Team", me: "Arun", profile: setup });
  const b = await T.join({ code: a.team.invite, me: "Ravi" });
  await assert.rejects(T.get({ teamId: a.team.id, memberId: a.member.id, token: "nope" }), { status: 403 });
  await T.remove({ teamId: a.team.id, memberId: a.member.id, token: a.member.token, targetId: b.member.id });
  await assert.rejects(T.get({ teamId: a.team.id, memberId: b.member.id, token: b.member.token }), { status: 403 });
  const old = a.team.invite;
  const n = await T.newlink({ teamId: a.team.id, memberId: a.member.id, token: a.member.token });
  assert.notEqual(n.team.invite, old);
  await assert.rejects(T.join({ code: old, me: "Stranger" }), { status: 404 });
  const c = await T.join({ code: n.team.invite, me: "Meera" });
  await T.leave({ teamId: c.team.id, memberId: c.member.id, token: c.member.token });
  const left = await T.get({ teamId: a.team.id, memberId: a.member.id, token: a.member.token });
  assert.deepEqual(left.team.members.map(m => m.name), ["Arun"]);
  await assert.rejects(T.info({ code: "../../etc" }), { status: 400 });
});

test("team: two people saving at the same moment both land", async () => {
  const store = memoryStore(), T = makeTeams(store);
  const a = await T.create({ name: "Team", me: "Arun", profile: setup });
  const joins = await Promise.all(["P1", "P2", "P3", "P4"].map(me => T.join({ code: a.team.invite, me })));
  const t = await T.get({ teamId: a.team.id, memberId: a.member.id, token: a.member.token });
  assert.equal(t.team.members.length, 5);
  assert.ok(joins.every(j => j.member.token));
  assert.ok(!JSON.stringify([...store._map.values()]).includes(a.member.token), "tokens are stored only as hashes");
});

test("team: setup size and names are checked", async () => {
  assert.throws(() => teamProfile({ big: "x".repeat(200000) }), { status: 413 });
  const T = makeTeams(memoryStore());
  await assert.rejects(T.create({ name: "", me: "A", profile: setup }), { status: 400 });
  const a = await T.create({ name: "  <b>Team</b> ", me: "A", profile: setup });
  assert.equal(a.team.name, "Team");
});

test("team: making a new link checks the token before writing anything", async () => {
  const store = memoryStore(), T = makeTeams(store);
  const a = await T.create({ name: "Team", me: "A", profile: setup });
  const before = store._map.size;
  await assert.rejects(T.newlink({ teamId: a.team.id, memberId: "nobody", token: "x" }), { status: 403 });
  await assert.rejects(T.newlink({ teamId: "Z".repeat(500) }), { status: 400 });
  assert.equal(store._map.size, before, "nothing written for a refused request");
});
test("team: a save based on an old version is refused with the newer setup, so the app can merge", async () => {
  const T = makeTeams(memoryStore());
  const a = await T.create({ name: "Team", me: "A", profile: setup });
  const b = await T.join({ code: a.team.invite, me: "B" });
  const base = b.team.rev;
  await T.save({ teamId: a.team.id, memberId: a.member.id, token: a.member.token, base, profile: { ...setup, city: "Pune" } });
  const err = await T.save({ teamId: b.team.id, memberId: b.member.id, token: b.member.token, base, profile: { ...setup, city: "Delhi" } }).catch(e => e);
  assert.equal(err.status, 409); assert.equal(err.team.profile.city, "Pune");
});
test("team: when the last person leaves, the old invite link stops working", async () => {
  const T = makeTeams(memoryStore());
  const a = await T.create({ name: "Team", me: "A", profile: setup });
  await T.leave({ teamId: a.team.id, memberId: a.member.id, token: a.member.token });
  await assert.rejects(T.join({ code: a.team.invite, me: "Intruder" }), { status: 404 });
  assert.throws(() => teamProfile(["x"]), { status: 400 });
});
