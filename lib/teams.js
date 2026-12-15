// Shared team Dossiers. One person sets Dossier up and invites people with a link; everyone who joins sees
// the same setup (company, rivals, lines of business, regions), and anyone in the team can change it.
// Storage is passed in, so this runs the same against Vercel Blob in production and memory in tests.
//
// What's stored: teams/<teamId>.json  { id, name, invite, profile, members[{ id, name, th, joined, creator }], ... }
//                invites/<code>.json  { teamId }
// Members prove who they are with a random token; only its hash (th) is stored.
import crypto from "node:crypto";

const rid = n => crypto.randomBytes(n).toString("base64url");
const hash = t => crypto.createHash("sha256").update(String(t)).digest("base64url");
const now = () => new Date().toISOString();
const ID = /^[A-Za-z0-9_-]{6,40}$/;
const MAX_MEMBERS = 60, MAX_PROFILE = 96 * 1024;

export class TeamError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (s, m) => { throw new TeamError(s, m); };

const cleanName = s => String(s || "").replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
// The shared setup. Personal details (whose name, which title, which lens) stay on each person's own phone.
export function teamProfile(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) fail(400, "Missing setup");
  const { name, role, lensRole, sample, ...rest } = p;
  if (Buffer.byteLength(JSON.stringify(rest)) > MAX_PROFILE) fail(413, "Setup is too large");
  return rest;
}
const view = (t, me) => ({
  id: t.id, name: t.name, invite: t.invite, profile: t.profile, rev: t.rev || 0, updatedAt: t.updatedAt, updatedBy: t.updatedBy,
  members: t.members.map(m => ({ id: m.id, name: m.name, joined: m.joined, creator: !!m.creator, me: m.id === me }))
});

export function makeTeams(store) {
  const teamPath = id => `teams/${id}.json`, invPath = c => `invites/${c}.json`;
  const readTeam = async id => { if (!ID.test(String(id || ""))) fail(400, "Bad team"); const r = await store.read(teamPath(id)); if (!r) fail(404, "This team no longer exists"); return r; };
  const auth = (t, memberId, token) => { const m = t.members.find(x => x.id === memberId); if (!m || !token || m.th !== hash(token)) fail(403, "You're not in this team any more"); return m; };
  // Read, change, write back; if someone else wrote in between, start again from their version.
  async function mutate(id, fn) {
    for (let i = 0; i < 10; i++) {
      const r = await readTeam(id);
      const next = await fn(structuredClone(r.data));
      try { await store.write(teamPath(id), next, { etag: r.etag }); return next; }
      catch (e) { if (!(e && e.conflict)) throw e; await new Promise(ok => setTimeout(ok, 40 + Math.random() * 120 * (i + 1))); }
    }
    fail(409, "Too many changes at once. Try again.");
  }
  async function teamForCode(code) {
    if (!ID.test(String(code || ""))) fail(400, "That invite link isn't valid");
    const inv = await store.read(invPath(code));
    if (!inv) fail(404, "That invite link has expired. Ask for a new one.");
    const r = await readTeam(inv.data.teamId);
    // An old link stops working the moment someone makes a new one.
    if (r.data.invite !== code) fail(404, "That invite link has expired. Ask for a new one.");
    return r.data;
  }

  return {
    async create({ name, me, profile }) {
      const who = cleanName(me), tn = cleanName(name);
      if (!who) fail(400, "Add your name"); if (!tn) fail(400, "Name the team");
      const id = rid(12), invite = rid(9), memberId = rid(8), token = rid(24);
      const t = { id, name: tn, invite, profile: teamProfile(profile), createdAt: now(), updatedAt: now(), updatedBy: who,
        members: [{ id: memberId, name: who, th: hash(token), joined: now(), creator: true }] };
      await store.write(teamPath(id), t, { create: true });
      await store.write(invPath(invite), { teamId: id }, { create: true });
      return { team: view(t, memberId), member: { id: memberId, token } };
    },
    // What the join page shows before someone joins: the team's name and who is in it. Not the setup.
    async info({ code }) {
      const t = await teamForCode(code);
      const by = (t.members.find(m => m.creator) || t.members[0] || {}).name || "";
      return { name: t.name, by, count: t.members.length, company: (t.profile && t.profile.company) || "" };
    },
    async join({ code, me }) {
      const who = cleanName(me); if (!who) fail(400, "Add your name");
      const t0 = await teamForCode(code);
      const memberId = rid(8), token = rid(24);
      const t = await mutate(t0.id, t => {
        if (t.invite !== code) fail(404, "That invite link has expired. Ask for a new one.");
        if (t.members.length >= MAX_MEMBERS) fail(409, "This team is full");
        t.members.push({ id: memberId, name: who, th: hash(token), joined: now() });
        return t;
      });
      return { team: view(t, memberId), member: { id: memberId, token } };
    },
    async get({ teamId, memberId, token }) {
      const { data: t } = await readTeam(teamId);
      auth(t, memberId, token);
      return { team: view(t, memberId) };
    },
    // base: the updatedAt of the setup the member was editing. If someone else saved since, nothing is written
    // and the member's app gets the newer setup back (409) to merge their change into and send again.
    async save({ teamId, memberId, token, profile, base }) {
      const p = teamProfile(profile);
      let stale = null;
      const t = await mutate(teamId, t => {
        const m = auth(t, memberId, token);
        // base is the version number the member was editing; any save since makes it stale.
        if (base != null && (t.rev || 0) !== base) { stale = t; return t; }
        t.profile = p; t.rev = (t.rev || 0) + 1; t.updatedAt = now(); t.updatedBy = m.name; return t;
      });
      if (stale) { const e = new TeamError(409, "Someone else changed the setup"); e.team = view(stale, memberId); throw e; }
      return { team: view(t, memberId) };
    },
    async rename({ teamId, memberId, token, name }) {
      const tn = cleanName(name); if (!tn) fail(400, "Name the team");
      const t = await mutate(teamId, t => { auth(t, memberId, token); t.name = tn; return t; });
      return { team: view(t, memberId) };
    },
    async remove({ teamId, memberId, token, targetId }) {
      const t = await mutate(teamId, t => {
        auth(t, memberId, token);
        if (targetId === memberId) fail(400, "Use Leave team to remove yourself");
        if (!t.members.some(m => m.id === targetId)) fail(404, "Already removed");
        t.members = t.members.filter(m => m.id !== targetId);
        return t;
      });
      return { team: view(t, memberId) };
    },
    // A fresh invite link; the old one stops working. People already in the team stay in.
    async newlink({ teamId, memberId, token }) {
      // Check who is asking before anything is written.
      const { data } = await readTeam(teamId); auth(data, memberId, token);
      const invite = rid(9);
      await store.write(invPath(invite), { teamId }, { create: true });
      const t = await mutate(teamId, t => { auth(t, memberId, token); t.invite = invite; return t; });
      return { team: view(t, memberId) };
    },
    async leave({ teamId, memberId, token }) {
      // When the last person leaves, the invite link stops working so nobody can take over an empty team.
      await mutate(teamId, t => { auth(t, memberId, token); t.members = t.members.filter(m => m.id !== memberId); if (!t.members.length) t.invite = "closed-" + rid(6); return t; });
      return { ok: true };
    }
  };
}

// In-memory storage with the same behaviour as the real one (ETags, create-only writes). Used by the tests.
export function memoryStore() {
  const m = new Map();
  return {
    async read(path) { const v = m.get(path); return v ? { data: structuredClone(v.data), etag: v.etag } : null; },
    async write(path, data, { etag, create } = {}) {
      const cur = m.get(path);
      if (create && cur) { const e = new Error("exists"); e.conflict = true; throw e; }
      if (etag && (!cur || cur.etag !== etag)) { const e = new Error("conflict"); e.conflict = true; throw e; }
      m.set(path, { data: structuredClone(data), etag: rid(6) });
    },
    _map: m
  };
}
