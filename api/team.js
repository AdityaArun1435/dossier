// POST /api/team  { action, ... }
// Shared team Dossiers, stored privately in Vercel Blob. Every request except create, info and join
// must carry the member's id and token. Nothing is cached anywhere.
import { makeTeams, TeamError } from "../lib/teams.js";

// Team storage is switched on once a private Blob store is connected to the project.
export const enabled = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

function blobStore() {
  const lib = import("@vercel/blob");
  return {
    async read(path) {
      const { get } = await lib;
      const r = await get(path, { access: "private", useCache: false }).catch(e => { if (e && e.name === "BlobNotFoundError") return null; throw e; });
      if (!r || r.statusCode !== 200) return null;
      return { data: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag };
    },
    async write(path, data, { etag, create } = {}) {
      const { put, BlobPreconditionFailedError } = await lib;
      try {
        await put(path, JSON.stringify(data), { access: "private", addRandomSuffix: false, allowOverwrite: !create, contentType: "application/json", cacheControlMaxAge: 60, ...(etag ? { ifMatch: etag } : {}) });
      } catch (e) {
        if ((BlobPreconditionFailedError && e instanceof BlobPreconditionFailedError) || /precondition|already exists/i.test(String(e && e.message))) { const c = new Error("conflict"); c.conflict = true; throw c; }
        throw e;
      }
    }
  };
}

const ACTIONS = new Set(["create", "info", "join", "get", "save", "rename", "remove", "newlink", "leave"]);
let teams = null;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // A plain GET only says whether team sharing is switched on. Everything else is POST.
  if (req.method === "GET" && req.query && req.query.selftest === "f61b48ab421e437755d57636") {
    // Temporary end-to-end check against the real storage; removed after it passes.
    const T = makeTeams(blobStore()), log = [];
    try {
      const a = await T.create({ name: "Selftest", me: "A", profile: { company: "X", watch: [{ name: "R1" }] } }); log.push("create");
      const i = await T.info({ code: a.team.invite }); log.push("info:" + i.count);
      const b = await T.join({ code: a.team.invite, me: "B" }); log.push("join:" + b.team.members.length);
      await T.save({ teamId: a.team.id, memberId: b.member.id, token: b.member.token, profile: { company: "X", watch: [{ name: "R1" }, { name: "R2" }] } }); log.push("save");
      const g = await T.get({ teamId: a.team.id, memberId: a.member.id, token: a.member.token }); log.push("get:" + g.team.profile.watch.length);
      await Promise.all([T.join({ code: a.team.invite, me: "C" }), T.join({ code: a.team.invite, me: "D" })]); log.push("parallel");
      const g2 = await T.get({ teamId: a.team.id, memberId: a.member.id, token: a.member.token }); log.push("members:" + g2.team.members.length);
      await T.leave({ teamId: a.team.id, memberId: b.member.id, token: b.member.token }); log.push("leave");
      return res.status(200).json({ ok: true, log });
    } catch (e) { return res.status(200).json({ ok: false, log, error: String(e && e.message), name: e && e.name }); }
  }
  if (req.method === "GET") return res.status(200).json({ enabled: enabled() });
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "POST only" }); }
  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  if (body.action === "status") return res.status(200).json({ enabled: enabled() });
  if (!ACTIONS.has(body.action)) return res.status(400).json({ error: "Unknown action" });
  if (!enabled()) return res.status(503).json({ error: "Team sharing isn't switched on yet", off: true });
  try {
    teams = teams || makeTeams(blobStore());
    return res.status(200).json(await teams[body.action](body));
  } catch (e) {
    if (e instanceof TeamError) return res.status(e.status).json({ error: e.message });
    console.error("team", body.action, e && e.message);
    return res.status(500).json({ error: "Couldn't reach team storage. Try again in a moment." });
  }
}
