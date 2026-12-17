// "What you're working on now": each line is "Project | rivals | search words". The card may send objects instead.
const csv = v => (Array.isArray(v) ? v : String(v || "").split(/,(?![^()]*\))/)).map(x => String(x).replace(/[*_`"]/g, "").trim()).filter(x => x.length >= 2).slice(0, 8);
export function parseBet(v) {
  if (v && typeof v === "object") return { name: String(v.name || v.project || "").trim().slice(0, 80), rivals: csv(v.rivals), words: csv(v.keywords || v.words) };
  const [name = "", rivals = "", words = ""] = String(v || "").replace(/^[\s\-*•\d.)]+/, "").split("|").map(x => x.trim());
  return { name: name.replace(/[*_`"]/g, "").slice(0, 80), rivals: csv(rivals), words: csv(words) };
}
export const betText = b => [b.name, b.rivals.join(", "), b.words.join(", ")].join(" | ").replace(/( \| )+$/, "");
export function parseBets(v) {
  const rows = Array.isArray(v) ? v : String(v || "").split(/\r?\n/);
  const seen = new Set();
  return rows.map(parseBet).filter(b => b.name.length >= 2 && !seen.has(b.name.toLowerCase()) && seen.add(b.name.toLowerCase())).slice(0, 6);
}
export const bets = p => parseBets((p && p.priorities) || []);
