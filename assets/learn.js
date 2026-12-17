// What Dossier learns from the reader on this device: which stories they open and which they hide.
// Nothing leaves the device. Pure functions, so the rules can be tested.
import { bets } from "./bets.js";

export const KEY = "dossier.learn.v1";
export const empty = () => ({ t: {}, s: {}, c: {}, x: [] });
const MAXC = 300;

const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hit = (title, term) => new RegExp(`(^|[^a-z0-9])${rx(term.toLowerCase())}([^a-z0-9]|$)`).test(String(title || "").toLowerCase());
const personName = s => String(s || "").replace(/\s*\(.*$/, "").trim();

// Everything the reader follows, by the list it lives in, so a suggestion can say where it would be removed from.
export function followed(p, rivals = []) {
  const out = [];
  const add = (term, where) => { term = String(term || "").trim(); if (term.length >= 3 && !out.some(o => o.term.toLowerCase() === term.toLowerCase())) out.push({ term, where }); };
  rivals.forEach(n => add(n, "watch"));
  (p.clients_or_partners || []).forEach(n => add(n, "clients_or_partners"));
  (p.people || []).forEach(n => add(personName(n), "people"));
  (p.sector_keywords || []).forEach(n => add(n, "sector_keywords"));
  bets(p).forEach(b => { b.rivals.forEach(n => add(n, "bet")); b.words.forEach(n => add(n, "bet")); });
  return out;
}
export const matches = (title, terms) => terms.filter(f => hit(title, f.term)).map(f => f.term);

// Names that keep turning up in stories the reader opens: two or three capitalised words, or an acronym.
const STOP = new Set(["The", "A", "An", "In", "On", "At", "For", "And", "Of", "To", "With", "By", "From", "As", "Is", "Are", "New", "How", "Why", "What", "Who", "India", "Indian", "US", "UK", "Q1", "Q2", "Q3", "Q4", "FY", "CEO", "CFO", "MD", "AI", "IPO", "Rs", "Crore", "Billion", "Million", "Says", "Report", "Update", "Exclusive", "Live", "Watch", "Opinion", "Analysis"]);
export function names(title) {
  const words = String(title || "").replace(/\s+[-–|]\s+[^-–|]+$/, "").split(/[\s,:;"“”‘’()]+/).filter(Boolean);
  const out = new Set();
  let run = [];
  const flush = () => { while (run.length && STOP.has(run[0])) run.shift(); while (run.length && STOP.has(run[run.length - 1])) run.pop(); if (run.length >= 2 && run.length <= 3) out.add(run.join(" ")); run = []; };
  words.forEach((w, i) => {
    const clean = w.replace(/[’']s$/, "").replace(/[.!?]+$/, "");
    if (/^[A-Z][a-z]+(?:[A-Z][a-z]+)?$|^[A-Z][a-z]*&[A-Z][a-z]*$/.test(clean) && i > 0) run.push(clean);
    else { flush(); if (/^[A-Z]{3,6}$/.test(clean) && !STOP.has(clean)) out.add(clean); }
  });
  flush();
  return [...out];
}

// kind: "open", "hide" or "unhide" (an undone hide).
export function record(sig, kind, title, label, terms) {
  const s = sig || empty(), d = kind === "open" ? [1, 0] : kind === "hide" ? [0, 1] : [0, -1];
  const bump = (bag, k) => { if (!k) return; const v = bag[k] || [0, 0]; bag[k] = [Math.max(0, v[0] + d[0]), Math.max(0, v[1] + d[1])]; };
  matches(title, terms).forEach(t => bump(s.t, t));
  bump(s.s, label);
  if (kind === "open") {
    const known = new Set(terms.map(f => f.term.toLowerCase()));
    names(title).filter(n => !known.has(n.toLowerCase())).forEach(n => { s.c[n] = (s.c[n] || 0) + 1; });
    const keys = Object.keys(s.c);
    if (keys.length > MAXC) keys.sort((a, b) => s.c[a] - s.c[b]).slice(0, keys.length - MAXC).forEach(k => delete s.c[k]);
  }
  return s;
}

// A section's pull: stories opened minus stories hidden. Sections the reader reads move up.
export const sectionScore = (sig, label) => { const v = (sig && sig.s[label]) || [0, 0]; return v[0] - v[1]; };
// Something followed that the reader keeps hiding and never opens.
const tiresome = v => v[1] >= 3 && v[1] >= 3 * v[0];
// A story about something the reader keeps hiding goes to the bottom of its section.
export const demoted = (sig, title, terms) => !!sig && matches(title, terms).some(t => tiresome(sig.t[t] || [0, 0]));

// Up to 5 of each: things to stop following, and names to start following.
export function suggestions(sig, terms, p) {
  if (!sig) return { drop: [], add: [] };
  const x = new Set(sig.x || []);
  const drop = terms.filter(f => tiresome(sig.t[f.term] || [0, 0]) && !x.has(`drop:${f.term}`)).slice(0, 5);
  const own = [p.company, p.company_full, p.name, p.city].filter(Boolean).map(s => s.toLowerCase());
  const add = Object.entries(sig.c).filter(([n, c]) => c >= 3 && !x.has(`add:${n}`) && !own.some(o => o.includes(n.toLowerCase()) || n.toLowerCase().includes(o)))
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([term, count]) => ({ term, count }));
  return { drop, add };
}
export const dismiss = (sig, key) => ({ ...sig, x: [...new Set([...(sig.x || []), key])].slice(-200) });

// The reader's own "leave out" list.
export const avoided = (title, avoid) => (avoid || []).some(a => a.length >= 3 && hit(title, a));
