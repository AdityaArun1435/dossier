// GET /api/go?u=<Google News article link>
// Opens the publisher's own article. Google's redirect pages sometimes show "unavailable" in a browser,
// so the link is resolved here and the reader is sent straight to the source. If that fails, Google's link is used.
import { resolveGoogle, publicHttps } from "./img.js";

export default async function handler(req, res) {
  const u = String(req.query.u || "");
  if (!/^https:\/\/news\.google\.com\/(rss\/)?articles\/[A-Za-z0-9_-]+/.test(u)) return res.status(400).end();
  let to = "";
  try { to = await resolveGoogle(u); } catch {}
  if (to && publicHttps(to)) {
    // An article's address never changes: keep the answer at the edge for a week.
    res.setHeader("Cache-Control", "public, s-maxage=604800");
  } else {
    to = u.replace("/rss/articles/", "/articles/");
    res.setHeader("Cache-Control", "public, s-maxage=300");
  }
  res.setHeader("Location", to);
  return res.status(302).end();
}
