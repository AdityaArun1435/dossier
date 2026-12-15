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
  if (req.method === "GET") return res.status(200).json({ enabled: enabled() });
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "POST only" }); }
  const raw = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : req.body;
  const body = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  if (body.action === "status") return res.status(200).json({ enabled: enabled() });
  if (!ACTIONS.has(body.action)) return res.status(400).json({ error: "Unknown action" });
  if (!enabled()) return res.status(503).json({ error: "Team sharing isn't switched on yet", off: true });
  try {
    teams = teams || makeTeams(blobStore());
    return res.status(200).json(await teams[body.action](body));
  } catch (e) {
    if (e instanceof TeamError) return res.status(e.status).json({ error: e.message, ...(e.team ? { team: e.team } : {}) });
    console.error("team", body.action, e && e.message);
    return res.status(500).json({ error: "Couldn't reach team storage. Try again in a moment." });
  }
}
