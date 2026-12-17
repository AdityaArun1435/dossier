// Dossier app: routing, rendering, live news and markets, and handing prompts to the reader's AI.
import { KEY, PREFS, FIELDS, SAMPLE, normalise, missing, parseCard, setupPrompt, initials, parsePeople } from "./profile.js";
import { PROVIDERS, target } from "./providers.js";
import { DESKS, searches, MARKETS, keep, REGIONS, dealValue, cityOf, guard, PRIORITY, LEGACY, industryWords, fieldHit } from "./desks.js";
import { ROLES, role, frontMix } from "./roles.js";
import * as P from "./prompts.js";
import * as LAB from "./lab.js";
import * as W from "./watch.js";
import { COMPANIES } from "./companies.js";
import { clusterItems, storyWords, sameStory } from "./cluster.js";
import * as L from "./learn.js";
import { bets, parseBets, betText } from "./bets.js";
const ownWord = name => String(name || "").toLowerCase().replace(/\b(ltd|limited|pvt|private|inc|corp|corporation|india|the|and)\b/g, "").replace(/[^a-z0-9]/g, "");

// ---------- small helpers ----------
const $ = id => document.getElementById(id);
const view = $("view");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Google News links go through /api/go, which opens the publisher's own page instead of Google's redirect.
const safeUrl = u => { u = String(u || ""); if (/^https:\/\/news\.google\.com\/(rss\/)?articles\//.test(u)) return `/api/go?u=${encodeURIComponent(u)}`; return /^https:\/\//.test(u) ? u : "#"; };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

let profile = (() => { const p = load(KEY, null); return p && !missing(normalise(p)).length ? normalise(p) : null; })();
let prefs = Object.assign({ provider: "chatgpt", len: "quick" }, load(PREFS, {}));
const savePrefs = () => store(PREFS, prefs);

function timeAgo(t) {
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
const first = p => (p.name || "").split(/\s+/)[0] || "";
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const fmt = (n, d = 2) => n == null ? "–" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });

let toastT;
let toastFn = null;
function toast(msg, ms = 3200, action) {
  const t = $("toast"); t.textContent = msg; toastFn = action ? action.fn : null;
  if (action) { const b = document.createElement("button"); b.type = "button"; b.className = "toast-act"; b.textContent = action.label; t.append(" ", b); }
  t.classList.toggle("act", !!action); t.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), ms);
}

// Activity log: what was opened or sent, kept on this device only.
const LOGK = "dossier.log.v1";
function logAct(what) {
  const l = load(LOGK, []); l.unshift([Date.now(), what]); store(LOGK, l.slice(0, 200));
}
const applyMask = () => document.body.classList.toggle("mask", !!prefs.mask);

// Theme: auto follows the phone; light and dark are the reader's choice.
const ICONS = {
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4v16" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',
  light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>'
};
function applyTheme() {
  const t = prefs.theme || "auto";
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const b = $("themeBtn"); b.innerHTML = ICONS[t];
  b.setAttribute("aria-label", `Theme: ${t === "auto" ? "follows your phone" : t}. Tap to change.`);
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", dark ? "#14120f" : "#f5f1e8"));
}
$("themeBtn").addEventListener("click", () => {
  const order = ["auto", "light", "dark"], t = order[(order.indexOf(prefs.theme || "auto") + 1) % 3];
  prefs.theme = t; savePrefs(); applyTheme();
  toast(t === "auto" ? "Theme follows your phone." : `${t[0].toUpperCase() + t.slice(1)} mode.`, 1800);
});

function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => legacyCopy(text));
  return Promise.resolve(legacyCopy(text));
}
function legacyCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch { return false; }
}

// ---------- live data ----------
const NEWS_TTL = 15 * 60 * 1000;
const MAX_PEOPLE = 24;
// Bump when the shape or quality of saved news changes, so copies saved by older versions are ignored.
const CACHE_V = "v41:";
try { Object.keys(sessionStorage).filter(x => /^(desk:|watch:|v\d+:)/.test(x) && !x.startsWith(CACHE_V)).forEach(x => sessionStorage.removeItem(x)); } catch {}
// Every news request on the page shares four lanes, so a full front page doesn't trip Google's rate limit.
let newsLanes = 4; const newsQueue = [];
function newsJSON(url) {
  return new Promise((resolve, reject) => {
    const run = () => { newsLanes--; getJSON(url).then(resolve, reject).finally(() => { newsLanes++; const nx = newsQueue.shift(); if (nx) nx(); }); };
    newsLanes > 0 ? run() : newsQueue.push(run);
  });
}
const memo = {};

async function getJSON(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function fetchDesk(id, force) {
  const k = `${CACHE_V}desk:${id}`;
  const hit = memo[k] || (() => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } })();
  // Only a complete, non-empty result is reused; anything that failed or came back empty is fetched again.
  if (!force && hit && Date.now() - hit.at < NEWS_TTL && !hit.failed && hit.groups.some(g => g.items.length)) return (memo[k] = hit);
  const list = searches(id, { ...profile, newsroom: await loadNewsroom(), lines: await ownLines() });
  // Group searches by look-back window so each window is one request.
  const byDays = {};
  list.forEach(s => (byDays[s.days] = byDays[s.days] || []).push(s));
  const groups = [];
  const batches = [];
  Object.entries(byDays).forEach(([days, ss]) => { for (let i = 0; i < ss.length; i += 8) batches.push([days, ss.slice(i, i + 8)]); });
  const own = [profile.company, ...profile.competitors, ...profile.clients_or_partners].map(ownWord).filter(Boolean).join(",");
  // Batches go out a few at a time, and a batch that comes back with failures is asked once more.
  const runBatch = async ([days, ss]) => {
    const qs = ss.map(s => `q=${encodeURIComponent(s.q)}`).join("&");
    const url = `/api/news?${qs}&days=${days}&n=${ss.some(s => s.must) ? 20 : 8}&own=${encodeURIComponent(own)}`;
    let data = await newsJSON(url);
    if ((data.results || []).some(r => r.error)) { await new Promise(r => setTimeout(r, 900)); data = await newsJSON(url).catch(() => data); }
    return data;
  };
  await pool(batches, 4, async ([days, ss]) => {
    try {
      const data = await runBatch([days, ss]);
      ss.forEach(s => {
        const r = (data.results || []).find(x => x.q === s.q.replace(/\s+/g, " ").trim());
        const raw = r ? r.items : [];
        let items = raw.filter(i => keep(s.must, i.title, s.name, s.ctx, s));
        // Sector searches whose headlines don't repeat the reader's own keywords: keep the top on-topic results
        // rather than leave the section empty. The search itself already named the industry.
        if (!items.length && (s.must === "field" || s.must === "fieldlead"))
          items = raw.filter(i => keep(s.must === "fieldlead" ? "lead" : "topic", i.title, s.name, s.ctx, { ...s, field: null })).slice(0, 3);
        groups.push({ label: s.label, person: s.person, order: list.indexOf(s), items: items.slice(0, 8).map(i => ({ ...i, desk: id, label: s.label })), error: r && r.error });
      });
    } catch (e) {
      ss.forEach(s => groups.push({ label: s.label, person: s.person, order: list.indexOf(s), items: [], error: "offline" }));
    }
  });
  // People with nothing in the window: look back 90 days for their latest news.
  const quietP = groups.filter(g => g.person && !g.items.length && !g.error).map(g => list[g.order]).filter(Boolean);
  for (let i = 0; i < quietP.length; i += 8) {
    const ss = quietP.slice(i, i + 8);
    try {
      const data = await newsJSON(`/api/news?${ss.map(x => `q=${encodeURIComponent(x.q)}`).join("&")}&days=90&n=20&own=${encodeURIComponent(own)}`);
      ss.forEach(x => {
        const r = (data.results || []).find(y => y.q === x.q.replace(/\s+/g, " ").trim()), gr = groups.find(g => g.order === list.indexOf(x));
        if (gr && r) gr.items = r.items.filter(it => keep(x.must, it.title, x.name, x.ctx, x)).slice(0, 4).map(it => ({ ...it, desk: id, label: x.label }));
      });
    } catch {}
  }
  groups.sort((a, b) => a.order - b.order);
  // Searches that share a label become one section, newest first.
  for (let i = groups.length - 1; i > 0; i--) {
    const j = groups.findIndex(g => g.label === groups[i].label);
    if (j < i) { groups[j].items.push(...groups[i].items); groups[j].error = groups[j].error && groups[i].error; groups.splice(i, 1); }
  }
  groups.forEach(g => g.items.sort((x, y) => (y.time || 0) - (x.time || 0)));
  // Within a desk, an event appears once, in the first section that found it; other outlets' versions become "more sources".
  const kept = [];
  groups.forEach(g => { g.items = clusterItems(g.items.filter(i => !unwanted(i)), kept); kept.push(...g.items); });
  const res = { at: Date.now(), groups, failed: groups.some(g => g.error) };
  // A desk with failed searches isn't kept, so the next visit asks again instead of showing an empty page.
  if (!res.failed && groups.some(g => g.items.length)) { memo[k] = res; try { sessionStorage.setItem(k, JSON.stringify(res)); } catch {} }
  return res;
}
// Run jobs a few at a time.
async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()); }));
}

async function fetchQuotes(symbols, force) {
  const k = `q:${symbols.join(",")}`;
  if (!force && memo[k] && Date.now() - memo[k].at < 5 * 60 * 1000) return memo[k].quotes;
  // The price service takes 16 symbols at a time, so longer lists go in parts.
  const parts = []; for (let i = 0; i < symbols.length; i += 16) parts.push(symbols.slice(i, i + 16));
  const res = await Promise.all(parts.map(p => getJSON(`/api/quotes?s=${encodeURIComponent(p.join(","))}`).catch(e => (parts.length > 1 ? { quotes: [] } : Promise.reject(e)))));
  memo[k] = { at: Date.now(), quotes: res.flatMap(d => d.quotes || []) };
  return memo[k].quotes;
}

const deskItems = res => res.groups.flatMap(g => g.items);
const forPrompt = items => items.map(i => ({ ...i, when: timeAgo(i.time) }));

// Front page: take the freshest few from each desk, in a fixed editorial order.
// The rivals list: Competitor Watch if set, otherwise the competitors from the profile.
const ownWatch = () => (profile.watch || []).length ? profile.watch : (profile.competitors || []).map(name => ({ name, site: "", ticker: "" }));
// Companies the reader is up against on what they're working on now are tracked as rivals too.
const watchList = () => {
  const own = ownWatch(), have = new Set(own.flatMap(c => W.names(c)).map(n => n.toLowerCase()));
  const extra = bets(profile).flatMap(b => b.rivals).filter(n => !have.has(n.toLowerCase()) && have.add(n.toLowerCase())).map(name => ({ name, site: siteFor(name) || "", ticker: "", bet: true }));
  return [...own, ...extra].slice(0, W.WATCH_MAX + 6);
};
// What the reader has opened and hidden on this device, and what they asked to leave out.
let learnSig = (() => { const v = load(L.KEY, null); return v && v.t ? v : L.empty(); })();
const saveLearn = () => store(L.KEY, learnSig);
const followTerms = () => L.followed(profile, ownWatch().flatMap(c => W.names(c)));
const storyTitle = el => { const a = el && el.querySelector(".sb a, h2 a, h3 a"); return a ? a.textContent.trim() : ""; };
// Stop following something everywhere it appears in the profile.
function dropFollow(term) {
  const t = String(term || "").toLowerCase(), same = x => String(x || "").replace(/\s*\(.*$/, "").trim().toLowerCase() === t;
  const pr = parseBets(profile.priorities).map(b => ({ ...b, rivals: b.rivals.filter(x => !same(x)), words: b.words.filter(x => !same(x)) }));
  const watch = (profile.watch || []).filter(c => !W.names(c).some(same));
  setProfile({ ...profile, watch, competitors: (profile.competitors || []).filter(x => !same(x)), clients_or_partners: (profile.clients_or_partners || []).filter(x => !same(x)),
    people: (profile.people || []).filter(x => !same(x)), sector_keywords: (profile.sector_keywords || []).filter(x => !same(x)), priorities: pr.map(betText) });
}
function addFollow(term, as) {
  if (as === "watch") {
    const own = ownWatch(); if (own.length >= W.WATCH_MAX) { toast(`You already watch ${W.WATCH_MAX} rivals. Remove one first.`); return; }
    saveWatch([...own, { name: term, site: siteFor(term) || "", ticker: "" }]);
  } else setProfile({ ...profile, sector_keywords: [...(profile.sector_keywords || []), term].slice(0, 12) });
}
// Opening a story counts once per session.
const opened = new Set();
const noteOpen = e => {
  const a = e.target.closest && e.target.closest("a[target=_blank]"); if (!a || a.closest(".srcs, .lead-more")) return;
  const box = a.closest(".story, .lead, .feat"); if (!box || !profile) return;
  const t = storyTitle(box); if (!t || opened.has(t)) return;
  opened.add(t); learnSig = L.record(learnSig, "open", t, box.dataset.l || "", followTerms()); saveLearn();
};
view.addEventListener("click", noteOpen);
view.addEventListener("auxclick", noteOpen);
// The learned section on the profile page, and the count shown on the front page.
const learnSuggest = () => L.suggestions(learnSig, followTerms(), profile);
function learnedHtml() {
  const sug = learnSuggest();
  const top = Object.keys(learnSig.s).filter(k => L.sectionScore(learnSig, k) > 0).sort((a, b) => bySection(a, b)).slice(0, 4);
  const rows = [
    ...sug.drop.map(d => { const v = learnSig.t[d.term] || [0, 0]; return `<li><span>You hid ${v[1]} stories about <b>${esc(d.term)}</b>${v[0] ? ` and opened ${v[0]}` : " and opened none"}.</span><span class="btnrow"><button class="btn small" data-act="learndrop" data-term="${esc(d.term)}">Stop following</button><button class="btn small ghost" data-act="learnno" data-key="${esc(`drop:${d.term}`)}">Keep it</button></span></li>`; }),
    ...sug.add.map(d => `<li><span><b>${esc(d.term)}</b> was in ${d.count} stories you opened.</span><span class="btnrow"><button class="btn small" data-act="learnadd" data-as="watch" data-term="${esc(d.term)}">Add as rival</button><button class="btn small ghost" data-act="learnadd" data-as="keyword" data-term="${esc(d.term)}">Follow</button><button class="btn small ghost" data-act="learnno" data-key="${esc(`add:${d.term}`)}">No</button></span></li>`)];
  return `${top.length ? `<p class="meta">Sections you read most move up: ${top.map(esc).join(", ")}.</p>` : ""}
    ${rows.length ? `<ul class="learn">${rows.join("")}</ul>` : `<p class="meta">Nothing to suggest yet. As you open and hide stories, the sections you read move up, stories about things you keep hiding sink, and names that keep turning up in what you open are suggested here.</p>`}`;
}
const unwanted = it => !showable(it) || L.avoided(it.title, profile && profile.avoid);
// Stories about things the reader keeps hiding sink to the bottom; sections they read rise.
const sinkTired = (items, terms = followTerms()) => { const keep = [], sink = []; items.forEach(it => (L.demoted(learnSig, it.title, terms) ? sink : keep).push(it)); return [...keep, ...sink]; };
const bySection = (a, b) => L.sectionScore(learnSig, b) - L.sectionScore(learnSig, a);
const deskTitle = id => ({ top: "Top stories", rivals: "Your rivals", people: "People & moves", industry: `Your industry`, economy: "Economy & markets", tech: "Tech & AI", city: profile.city || "Your city" })[id];
const deskHref = id => id === "rivals" ? "#watch" : id === "top" ? "#desk-economy" : `#desk-${id}`;
// Rivals read newest first; weak stories are already filtered out by relevance.
// Front page rivals: the last three days come first, most important first; older stories only fill gaps.
// Without this, one big deal from last week sits at the top for days.
const rankRivals = items => {
  const cut = Date.now() - 3 * 864e5, fresh = i => (i.time || 0) >= cut;
  return [...items].sort((a, b) => (fresh(b) - fresh(a)) || (fresh(a) ? (b.score || 0) - (a.score || 0) : 0) || (b.time || 0) - (a.time || 0));
};

// Stories already owned by a higher-priority desk, so each story lives in one place.
async function claimedBefore(id, force) {
  const higher = PRIORITY.slice(0, PRIORITY.indexOf(id));
  const sets = await Promise.all(higher.map(h => h === "rivals"
    ? (watchList().length ? fetchWatch(force).then(r => r.items).catch(() => []) : [])
    : fetchDesk(h, force).then(deskItems).catch(() => [])));
  return new Set(sets.flat().map(i => hkey(i.title)));
}

// Front page: a few stories from each desk, under its own heading, in the order the reader's role cares about.
async function frontSections(force) {
  // The day's biggest stories lead the page, whatever the reader's role.
  const mix = [["top", 5], ...frontMix(profile.lensRole).filter(([id]) => id !== "rivals" || watchList().length)];
  const data = {}, failed = new Set();
  await Promise.all(mix.map(async ([id]) => {
    data[id] = id === "rivals" ? await fetchWatch(force).then(r => sinkTired(rankRivals(r.items))).catch(() => [])
      : await fetchDesk(id, force).then(r => { if (r.failed && !r.groups.some(g => g.items.length)) failed.add(id); return [...r.groups].sort((a, b) => bySection(a.label, b.label)).map(g => sinkTired([...g.items])); }).catch(() => { failed.add(id); return []; });
  }));
  const taken = [], picks = {};
  // Claim in priority order so a story goes to its proper home, then show in the role's order.
  // Top stories claim last, so a story about a rival stays under "Your rivals".
  [...PRIORITY, "top"].forEach(id => {
    const entry = mix.find(m => m[0] === id); if (!entry) return;
    const n = entry[1], out = [];
    // One event, one row across the whole front page.
    const take = it => { if (unwanted(it)) return false; const c = clusterItems([it], taken); if (!c.length) return false; taken.push(c[0]); out.push(c[0]); return true; };
    if (id === "rivals") {
      // One story per rival first, so the section shows several companies.
      const used = new Set();
      for (const it of data[id]) { if (out.length >= n) break; if (!used.has(it.ci) && take(it)) used.add(it.ci); }
      for (const it of data[id]) { if (out.length >= n) break; take(it); }
    }
    else {
      // Round-robin across the desk's sections so one search doesn't take every slot.
      const lists = data[id] || [];
      while (out.length < n && lists.some(l => l.length)) for (const l of lists) { const it = l.shift(); if (it) take({ ...it, deskName: it.label }); if (out.length >= n) break; }
    }
    // Newest first within every section.
    picks[id] = out.sort((a, b) => (b.time || 0) - (a.time || 0));
  });
  return mix.map(([id]) => ({ id, title: deskTitle(id), items: picks[id] || [], failed: failed.has(id) }));
}

// ---------- AI hand-off ----------
let pending = null, pendingTitle = "";
function launch(prompt, title, sub) {
  pending = prompt; pendingTitle = title || "";
  const prov = [...PROVIDERS].sort((a, b) => (a.id === prefs.provider ? -1 : b.id === prefs.provider ? 1 : 0));
  openSheet(`
    <h3 id="sheetTitle">${esc(title || "Open in your AI")}</h3>
    <p class="sub">${esc(sub || "Dossier writes the question. Your own AI searches the web and answers it.")}</p>
    <div class="prov">${prov.map(p => `<button data-prov="${p.id}" class="${p.id === prefs.provider ? "pref" : ""}">
      <span>Open in ${esc(p.name)}</span><small>${p.prefill ? "Ready to send" : "Paste once"}</small></button>`).join("")}
      <button data-prov="copy"><span>Just copy it</span><small>Paste anywhere</small></button>
    </div>
    <details class="peek"><summary>See exactly what will be sent</summary><pre>${esc(prompt)}</pre></details>`);
}

function sendTo(id, prompt) {
  copyText(prompt);
  if (id === "copy") { toast("Copied. Paste it into any AI app."); return; }
  const t = target(id, prompt);
  prefs.provider = id; savePrefs();
  logAct(`Sent "${(pendingTitle || "a question").slice(0, 60)}" to ${t.provider.name}`);
  const w = window.open(t.href, "_blank", "noopener");
  if (!w) location.href = t.href;
  toast(t.prefilled ? `Opening ${t.provider.name}. If the box is empty, paste: it's copied.` : `Copied. Paste it into ${t.provider.name} and send.`, 5200);
}

// ---------- sheet ----------
let sheetOpener = null;
const BEHIND = ["view", "mast", "side", "tabs"];
function openSheet(html) {
  const s = $("sheet");
  if (s.hidden) sheetOpener = document.activeElement;
  s.innerHTML = `<div class="grab" aria-hidden="true"></div><button type="button" class="sheet-x" data-close aria-label="Close">×</button>${html}`;
  $("toast").classList.remove("on");
  s.hidden = false; $("sheetBack").hidden = false;
  // While the sheet is open, the page behind can't be reached with Tab or scrolled.
  BEHIND.forEach(id => { const el = $(id); if (el) el.inert = true; });
  document.documentElement.classList.add("sheet-open");
  // On phones, don't pop the keyboard open: focus the sheet itself instead of its first field.
  const f = matchMedia("(pointer:fine)").matches ? s.querySelector("input, textarea, button:not(.sheet-x)") : null;
  if (f) f.focus(); else { s.tabIndex = -1; s.focus({ preventScroll: true }); }
  s.scrollTop = 0;
}
// Drag the sheet down by its top edge (or anywhere when it's scrolled to the top) to close it, like a native bottom sheet.
(() => {
  const s = $("sheet"); let y0 = null, dy = 0, drag = false;
  s.addEventListener("touchstart", e => {
    if (isWide() || e.touches.length !== 1 || s.scrollTop > 0) { y0 = null; return; }
    if (e.target.closest("input, textarea, select, #stkWrap, svg")) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; drag = false;
  }, { passive: true });
  s.addEventListener("touchmove", e => {
    if (y0 == null) return;
    const d = e.touches[0].clientY - y0;
    if (!drag && (d < 6 || s.scrollTop > 0)) { if (d < -6) y0 = null; return; }
    drag = true; dy = Math.max(0, d); e.preventDefault();
    s.style.transition = "none"; s.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 == null) return; y0 = null; if (!drag) return; drag = false;
    s.style.transition = ""; s.style.transform = "";
    if (dy > 90) closeSheet(); dy = 0;
  };
  s.addEventListener("touchend", end); s.addEventListener("touchcancel", end);
})();
function closeSheet() {
  if ($("sheet").hidden) { pending = null; return; }
  $("sheet").hidden = true; $("sheetBack").hidden = true; pending = null;
  BEHIND.forEach(id => { const el = $(id); if (el) el.inert = false; });
  document.documentElement.classList.remove("sheet-open");
  if (sheetOpener && sheetOpener.isConnected && sheetOpener.focus) sheetOpener.focus();
  sheetOpener = null;
}
$("sheetBack").addEventListener("click", closeSheet);
$("toast").addEventListener("click", e => { if (e.target.closest(".toast-act") && toastFn) { const f = toastFn; toastFn = null; $("toast").classList.remove("on"); f(); } });
$("sheet").addEventListener("click", e => {
  if (e.target.closest("[data-close]")) { closeSheet(); return; }
  const lz = e.target.closest("[data-lens]");
  if (lz) { setProfile({ ...profile, lensRole: lz.dataset.lens }); closeSheet(); go(); toast(`Now ranked for the ${role(lz.dataset.lens).full}.`); return; }
  const sa = e.target.closest("[data-sact]");
  if (sa && sa.dataset.sact === "stockrange") { stockRange = sa.dataset.r; document.querySelectorAll("#stkSeg button").forEach(x => x.setAttribute("aria-pressed", x.dataset.r === stockRange)); loadStock(); return; }
  if (sa && sa.dataset.sact === "watchsave") {
    const list = W.parseWatch($("watchText").value);
    const own = $("ownTicker").value.trim().toUpperCase();
    if (!list.length && $("watchText").value.trim()) { $("watchErr").textContent = "Couldn't read that. Put one rival per line, like: Eurofins | eurofins.com | ERF.PA"; return; }
    if (watchIntoForm && $("editForm")) {
      $("f_watch").value = W.watchText(list); $("formChips").innerHTML = wchipsHtml(list);
      if ($("f_company_ticker")) $("f_company_ticker").value = own;
      closeSheet(); toast(list.length ? `${list.length} ${list.length === 1 ? "rival" : "rivals"} added. Save the form to keep ${list.length === 1 ? "it" : "them"}.` : "Rivals cleared. Save the form to keep it."); return;
    }
    saveWatch(list, own); closeSheet(); go(); toast(list.length ? `Watching ${list.length} rivals.` : "List cleared."); return;
  }
  if (sa && sa.dataset.sact === "watchaifill") { closeSheet(); launch(P.watchList(profile || normalise({ company: ($("f_company") || {}).value, industry: ($("f_industry") || {}).value, country: ($("f_country") || {}).value })), "Build my rivals list", "Your AI lists up to 20 rivals, one per line. Copy its reply and paste it into Edit list."); return; }
  const b = e.target.closest("[data-prov]");
  if (b && pending) { const p = pending, t = pendingTitle; closeSheet(); pendingTitle = t; sendTo(b.dataset.prov, p); }
});
addEventListener("keydown", e => { if (e.key === "Escape" && !$("sheet").hidden) closeSheet(); });
view.addEventListener("keydown", e => { const t = e.target.closest && e.target.closest(".mkt.tap"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openStock(t.dataset.s, t.dataset.n); } });

// ---------- rendering pieces ----------
let REG = []; // stories on screen, so buttons can refer to them by index
const reg = it => REG.push(it) - 1;

const HIDE = "dossier.hidden.v1";
const hiddenSet = (() => { try { return new Set(JSON.parse(localStorage.getItem(HIDE) || "[]")); } catch { return new Set(); } })();
const hkey = t => String(t || "").toLowerCase().slice(0, 70);
// Shown only if not hidden by the reader and still a real headline once cleaned (never a lone "Review").
const showable = it => !hiddenSet.has(hkey(it.title)) && W.headlineOk(W.cleanTitle(it.title));
// Company names in headlines are set in bold: rivals, the reader's company, competitors and clients.
let nameRe = null, nameKey = "";
// Company names in headlines are set in bold: the reader's rivals and clients, well-known companies,
// and any name that ends like a company ("... Bank", "... Labs", "... Ltd").
const CO_SUFFIX = "(?:Ltd|Limited|Inc|Corp|Corporation|Group|Bank|Labs|Laboratories|Technologies|Pharma|Pharmaceuticals|Holdings|Industries|Motors|Capital|Partners|Ventures|Systems|Solutions|Healthcare|Biosciences|Biologics|Therapeutics|Energy|Finance|Insurance|Airlines|Steel|Cements?|Securities|AMC|Scientific|Diagnostics|Lifesciences|Enterprises|Electronics|Biotech|Logistics|Foods|Chemicals|plc|SA|AG|SE|NV)";
function boldNames(html) {
  if (!profile) return html;
  const mine = [...watchList().flatMap(c => W.names(c)), profile.company, ...(profile.competitors || []), ...(profile.clients_or_partners || [])]
    .map(n => String(n || "").replace(/\b(limited|ltd|pvt|private|inc|plc|group|global|scientific|laboratories)\.?$/i, "").trim()).filter(n => n.length >= 2);
  const key = mine.join("|");
  if (key !== nameKey) {
    nameKey = key;
    const rx = n => esc(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const known = [...new Set([...mine, ...COMPANIES])].sort((a, b) => b.length - a.length).map(rx);
    // One pass: a run of capitalised words ending in a company word, or a known name. Case matters, so "element of" stays plain.
    // Leading words that can't start a company name ("Why", "Shares Of") are skipped.
    const stop = "(?!(?:Why|How|What|When|Where|Who|The|A|An|Of|As|In|On|At|For|To|And|Or|OR|AND|After|Before|Over|With|From|By|Into|Shares|Stock|Stocks|Is|Are|Was|Will|Can|Could|New|Top|Here|Here's|Update|Exclusive|Breaking|Watch|Inside|Big|India|Indian|US|UK|Global|Q[1-4])\\b)";
    const word = `(?:${stop}[A-Z][\\w'’.-]*|&amp;)`;
    nameRe = new RegExp(`(^|[^\\w&;>])((?:${word}\\s){1,3}${CO_SUFFIX}|${known.join("|")})(?![\\w])`, "g");
  }
  return boldFacts(html.replace(nameRe, (m, pre, name) => `${pre}<strong>${name}</strong>`));
}
// The facts that make a headline worth reading: the people in it and the numbers.
// Who to bold: institutions that are always news, the weekly-checked names in data/newsroom.json,
// and whatever names are trending in today's top stories. Nothing here needs editing by hand.
const ALWAYS = ["RBI", "SEBI", "Fed", "ECB", "G20", "WTO", "IMF", "OPEC", "NATO", "UN"];
let newsroom = null, trending = [], VIP_RE = null, vipKey = "";
// What the reader's own company does, line by line (from data/companies.json), so Your Industry covers all of it.
async function ownLines() {
  if (!coData) coData = await getJSON("/data/companies.json").catch(() => ({ companies: [] }));
  const me = coProfile({ name: profile.company, site: siteFor(profile.company) || "" });
  return (me && me.lines) || [];
}
async function loadNewsroom() {
  if (!newsroom) newsroom = await getJSON("/data/newsroom.json").catch(() => ({}));
  return newsroom;
}
function vipRe() {
  const N = newsroom || {}, names = [...ALWAYS, N.india_pm, ...(N.india_policymakers || []), ...(N.india_business_leaders || []), ...(N.world_leaders || []), ...(N.global_ceos || []), ...(N.ai_names || []), ...trending]
    .filter(n => n && n.length >= 2).flatMap(n => { const w = n.split(" "); return w.length > 1 ? [n, w[w.length - 1]] : [n]; });
  const key = names.join("|");
  if (key !== vipKey || !VIP_RE) { vipKey = key; VIP_RE = new RegExp(`(^|[^\\w&;>])(${[...new Set(names)].sort((a, b) => b.length - a.length).map(n => esc(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w])`, "g"); }
  return VIP_RE;
}
// Trending: names that several different stories in today's top news mention. Worked out fresh on every load.
const NOT_NAMES = new Set("Review Reviews Analysis Perspective Opinion Commentary Editorial Column Essay Interview Explainer Explained Exclusive Breaking Insight Factbox Podcast The A An In On At For To Of And Or But With From By As Is Are Was Be After Before Over Under Into About Amid New News Live Latest Update Watch Video Why How What When Where Who Which This That These Here There Says Said Report Reports Exclusive Breaking Opinion Analysis Explained Top Big First Last Next Day Week Month Year Today Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec India Indian US UK PM CEO Govt Government Minister Market Markets Stocks Stock Shares Sensex Nifty".split(" "));
function findTrending(items) {
  const cut = Date.now() - 36 * 36e5, count = new Map();
  items.filter(i => (i.time || 0) >= cut).forEach(it => {
    const seen = new Set();
    // Runs of capitalised words, e.g. "G20 Summit", "Merz", "Supreme Court", "OpenAI".
    for (const m of W.cleanTitle(it.title).matchAll(/\b([A-Z][\w'’.-]*[A-Za-z0-9](?:\s+(?:of\s+)?[A-Z][\w'’.-]*[A-Za-z0-9]){0,2})\b/g)) {
      const words = m[1].split(/\s+/).filter(w => !NOT_NAMES.has(w.replace(/['’]s$/, "")));
      if (!words.length) continue;
      const term = words.join(" ").replace(/['’]s$/, "");
      if (term.length < 3 || /^\d/.test(term) || seen.has(term)) continue;
      seen.add(term); count.set(term, (count.get(term) || 0) + 1);
    }
  });
  const ranked = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([t]) => t);
  // Drop a name that is part of a longer trending one ("Merz" when "Friedrich Merz" is there).
  return ranked.filter((t, i) => !ranked.slice(0, i).some(u => u.includes(t) || t.includes(u))).slice(0, 8);
}
const FIG_RE = /(^|[\s(])((?:US\$|\$|₹|Rs\.? ?|€|£|¥)\s?[\d,.]+\s?(?:lakh crore|crore|cr|billion|bn|million|mn|trillion|tn|[kmb])?\b|[\d,.]+\s?(?:lakh crore|crore|billion|million|trillion)\b|[\d.]+\s?%|[\d]+\s?(?:bps|bp|basis points)\b)/gi;
function boldFacts(html) {
  // Only text outside existing <strong> tags is touched.
  return html.split(/(<strong>.*?<\/strong>)/).map(part => part.startsWith("<strong>") ? part
    : part.replace(vipRe(), (m, pre, n) => `${pre}<strong>${n}</strong>`).replace(FIG_RE, (m, pre, n) => `${pre}<strong>${n}</strong>`)).join("");
}
// The first well-known company named in a headline that has a logo on file.
const NO_LOGO = new Set(["Element", "Pace", "Curia", "ICON", "Advent", "Titan", "Ola", "Eternal", "NSF", "Waters", "GIC", "EQT", "Bain", "Jio", "Tata"]);
let coRe = null, coKey = "";
function titleSite(title) {
  if (!leaders || !profile) return "";
  const names = [...new Set([...watchList().flatMap(c => W.names(c)), profile.company, ...COMPANIES])].filter(n => n && n.length >= 2 && !NO_LOGO.has(n));
  const key = names.length + ":" + Object.keys(leaders.sites || {}).length;
  if (key !== coKey) { coKey = key; coRe = new RegExp(`(?:^|[^\\w])(${names.sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w])`, "g"); }
  for (const m of String(title).matchAll(coRe)) { const s = siteFor(m[1]); if (s) return s; }
  return "";
}
// The company a headline is about: the first well-known name in it, else its opening capitalised words.
function coName(title) {
  titleSite("");
  if (coRe) for (const m of String(title).matchAll(coRe)) return m[1].toLowerCase();
  const m = String(title).match(/^((?:[A-Z][\w&.'’-]*\s){1,3})/);
  return m ? m[1].trim().toLowerCase() : "";
}
let leadersP = null;
const loadLeaders = () => leadersP = leadersP || getJSON("/data/leaders.json").then(d => (leaders = d)).catch(() => (leaders = { companies: {}, fields: [], sites: {} }));
function leadHtml(it, related = []) {
  const i = reg(it), age = Date.now() - (it.time || 0), outlets = (it.more || []).length + 1;
  const more = [...related.map(r => ({ t: W.cleanTitle(r.title), link: r.link, src: r.source, time: r.time })), ...(it.more || []).slice(0, Math.max(0, 4 - related.length)).map(m => ({ t: `Read it on ${m.source}`, link: m.link, src: "", time: m.time }))].slice(0, 4);
  return `<article class="lead" data-l="${esc(it.label || it.deskName || "")}" style="--dc0:${DESK_TINT[it.secId] || "var(--accent)"}">
    <div class="lead-main">
      <div class="lead-txt">
        <div class="lead-top"><span class="${age < 36e5 ? "live" : "ago"}">${esc(ageTxt(it.time).replace(/^(\d+) (min|hr)$/, (m, n, u) => `${n} ${u}${n === "1" ? "" : "s"}`).toUpperCase())} AGO</span><span class="kicker">${esc(it.secTitle || it.deskName || "Top story")}</span></div>
        <h2><a href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(it.title)))}</a></h2>
        <div class="row"><span class="meta src-l">${it.site ? logo(it.site, 16) : ""}${esc(it.source)}${outlets > 1 ? ` · covered by ${outlets} outlets` : ""}</span><button class="why" data-act="story" data-i="${i}">${forUs()} →</button></div>
      </div>
      <a class="lead-pic" href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${pic(it, "lead-img")}</a>
    </div>
    ${more.length ? `<div class="lead-more"><p class="lm-h">More coverage</p><ul>${more.map(m => `<li><a href="${esc(safeUrl(m.link))}" target="_blank" rel="noopener">${m.src ? boldNames(esc(m.t)) : esc(m.t)}</a><span class="meta">${m.src ? `${esc(m.src)} · ` : ""}${esc(timeAgo(m.time))}</span></li>`).join("")}</ul></div>` : ""}
  </article>`;
}
// Other outlets that reported the same event.
const moreSrc = it => (it.more || []).length ? `<details class="srcs"><summary>+${it.more.length} more source${it.more.length > 1 ? "s" : ""}</summary><ul>${it.more.map(m => `<li><a href="${esc(safeUrl(m.link))}" target="_blank" rel="noopener">${m.site ? logo(m.site, 14) : ""}${esc(m.source)}</a>${m.time ? ` <span class="meta">· ${esc(timeAgo(m.time))}</span>` : ""}</li>`).join("")}</ul></details>` : "";
function storyLi(it, showDesk, hidden, thumb) {
  const i = reg(it);
  // Rival stories carry the rival's logo in the kicker; other stories the logo of the first company named.
  const co = it.company && it.ci != null ? (watchList()[it.ci] || {}).site || siteFor(it.company) : "";
  const tco = co ? "" : titleSite(it.title);
  const kick = showDesk || it.why ? `<div class="kicker">${showDesk ? `<span class="${it.company ? "kco" : ""}">${co ? logo(co, 18) : ""}${esc(it.deskName || it.label)}</span>` : ""}${it.why ? `<span class="tag">${esc(it.why)}</span>` : ""}</div>` : "";
  return `<li class="story" data-l="${esc(it.label || it.deskName || "")}"${hidden ? " hidden" : ""}>
    <button class="hide-x" data-act="hide" data-k="${esc(hkey(it.title))}" aria-label="Hide this story" title="Hide this story">×</button>
    ${kick}
    <div class="sb"><h4>${tco ? logo(tco, 18) : ""}<a href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(it.title)))}</a></h4>${thumb ? pic(it, "thumb") : ""}</div>
    <div class="row"><span class="meta src-l">${it.site ? logo(it.site, 16) : ""}${it.release ? `<span class="rel">Press release</span> ` : it.official ? `<span class="rel">Official</span> ` : ""}${esc(it.source)} · <span class="${Date.now() - (it.time || 0) < 36e5 ? "tnew" : ""}">${esc(timeAgo(it.time))}</span></span><button class="why" data-act="story" data-i="${i}">${forUs()} →</button></div>${moreSrc(it)}</li>`;
}

const skeleton = (n = 5) => `<div aria-hidden="true">${Array.from({ length: n }, (_, i) => `<div class="skel" style="width:${92 - (i % 3) * 14}%"></div><div class="skel" style="width:40%;height:10px"></div>`).join("")}</div>`;

function lenSeg() {
  return `<div class="seg" role="group" aria-label="Brief length">${Object.entries(P.LENGTHS).map(([k, v]) =>
    `<button data-act="len" data-len="${k}" aria-pressed="${prefs.len === k}">${v.label}</button>`).join("")}</div>`;
}

function spark(vals, up) {
  if (!vals || vals.length < 2) return "";
  const min = Math.min(...vals), max = Math.max(...vals), w = 84, h = 26, r = max - min || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${h - 2 - ((v - min) / r) * (h - 4)}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(${up ? "--up" : "--down"})" stroke-width="1.5"/></svg>`;
}
const chg = q => q.pct == null ? `<span class="meta">–</span>` :
  `<span class="${q.pct >= 0 ? "up" : "down"}">${q.pct >= 0 ? "▲" : "▼"} ${fmt(Math.abs(q.pct))}%</span>`;

const install = () => {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return "";
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return `<div class="install"><b>Keep Dossier on your home screen.</b> ${ios
    ? "In Safari, tap the Share button, then <b>Add to Home Screen</b>."
    : deferredInstall ? `<button class="linkbtn" data-act="install">Install Dossier</button> to open it like an app.`
    : "In Chrome, open the menu (⋮) and tap <b>Add to Home screen</b>."}</div>`;
};

const foot = () => `<div class="foot">Headlines are found through Google News and shown only from established publishers and official sources; company press releases are labelled. Market data from Yahoo Finance, may be delayed. ${team ? `Your team's setup is shared with the people in ${esc(team.name)}; your name and choices stay on this device.` : "Your profile is saved only on this device."} Answers are written by the AI app you choose and can contain mistakes: check anything you act on.</div>`;

// ---------- pages ----------
const PAGES = {};

PAGES.setup = () => `
  <div class="setup-grid"><div class="setup-hero">
  <div class="welcome">
    <div class="kicker">Welcome</div>
    <h2>Your morning brief, written around you.</h2>
    <p class="lede">Dossier reads the news for your company, your rivals, your industry, India and the world, then hands it to the AI app you already use to explain what it means for you.</p>
    <div class="promise">
      <div><b>Personal</b>Built from your LinkedIn profile.</div>
      <div><b>Live</b>Fresh headlines every time you open it.</div>
      <div><b>Private</b>No sign-up. Saved only on your phone.</div>
    </div>
  </div>
  <ul class="inside" aria-label="What's inside">
    <li><b>Front page</b><span>The biggest stories for you, newest first, with a two-minute brief.</span></li>
    <li><b>Rivals</b><span>Every move by the companies you compete with, plus who runs them.</span></li>
    <li><b>Your industry</b><span>Regulation, deals, expansions and launches across your sector.</span></li>
    <li><b>Markets and rates</b><span>Live prices, currencies, central bank decisions and results.</span></li>
    <li><b>Team</b><span>Send one link and your team sees exactly what you see.</span></li>
  </ul>
  </div>
  <section class="setup-card" aria-labelledby="setupH">
  <hr class="rule double setup-hr">
  <h3 id="setupH">Set up in two minutes</h3>
  <ol class="steps">
    <li><h4>Pick your AI app</h4><p>The one you already use. You can change it any time.</p>
      <div class="pick" role="group" aria-label="AI app">${PROVIDERS.map(p => `<button data-act="pickprov" data-id="${p.id}" aria-pressed="${prefs.provider === p.id}">${esc(p.name)}</button>`).join("")}</div></li>
    <li><h4>Get your LinkedIn profile</h4>
      <div class="how"><b>On a computer:</b> open your LinkedIn profile, tap <b>More</b> (or <b>Resources</b>), then <b>Save to PDF</b>.</div>
      <div class="how"><b>On a phone:</b> take 2 or 3 screenshots of your LinkedIn profile: the top, About and Experience.</div></li>
    <li><h4>Let your AI read it</h4><p>We copy a setup message and open your AI. Attach the PDF or screenshots, then send. Your AI first guesses what you're working on and what to watch. Reply "ok", or correct it: that's what makes the brief yours.</p>
      <button class="btn" data-act="setupgo">Copy message &amp; open<span id="provName">${esc((PROVIDERS.find(p => p.id === prefs.provider) || PROVIDERS[0]).name)}</span></button></li>
    <li><h4>Paste the reply here</h4><p>Your AI replies with a short profile card. Copy all of it and paste below.</p>
      <textarea class="in" id="card" placeholder='{ "name": "...", "role": "...", ... }' aria-label="Profile card from your AI"></textarea>
      <div class="err" id="cardErr" role="alert"></div>
      <div class="btnrow" style="margin-top:12px"><button class="btn" data-act="savecard">Save my profile</button></div></li>
  </ol>
  <p class="meta" style="margin-top:6px">Prefer not to use LinkedIn? <button class="linkbtn" data-act="manual">Fill it in by hand</button> · or <button class="linkbtn" data-act="sample">look around with a sample profile</button></p>
  </section></div>
  ${foot()}`;

PAGES.front = () => {
  const L = P.LENGTHS[prefs.len];
  return `<div class="front-grid"><div class="front-main">
  ${profile.sample ? `<p class="meta">You're viewing a sample profile<span class="sample-flag">Sample</span> <a href="#setup" class="linkbtn">Set up yours</a></p>` : ""}
  <div class="briefbar">
    <p>${esc(greeting())}, ${esc(first(profile))}. Your brief for today:</p>
    <ul class="quick" id="quick">${skeleton(3)}</ul>
    ${lenSeg()}
    <button class="btn block" data-act="brief">Brief me in ${esc(L.label.toLowerCase() === "deep dive" ? "depth" : L.label)}</button>
  </div>
  <div class="tape" id="tape" aria-label="Live market prices"><div class="tape-track" id="tapeTrack">${tapeList().map(([, n]) => `<div class="tq"><b>${esc(n)}</b><span class="meta">…</span></div>`).join("").repeat(2)}</div></div>
  <p class="meta tape-note"><span class="pulse-dot"></span>Live prices, refreshed every minute. Tap the tape to pause.</p>
  <nav class="trend" id="trend" aria-label="Trending"></nav>
  <div id="frontLead"></div>
  <div id="frontNews">${skeleton(8)}</div>
  <div class="section-title"><h3>Tools</h3><a href="#desks">All desks →</a></div>
  <div class="actions">
    <a class="act" href="#prep"><span class="kicker">Meeting Prep</span><b>Brief me before a meeting</b><small>One page on any company or person.</small></a>
    <button class="act" data-act="compare"><span class="kicker">Rivals</span><b>How do we compare?</b><small>${esc(profile.company)} vs your competitors.</small></button>
    <a class="act" href="#group"><span class="kicker">Group Brief</span><b>For the WhatsApp group</b><small>A short brief ready to forward.</small></a>
  </div>
  ${install()}
  ${foot()}</div>
  <aside class="front-side" aria-label="Latest, markets and dates">
    <div class="sc"><h3>Latest</h3><ol class="latest-rail" id="sLatest">${skeleton(4)}</ol></div>
    <div class="sc"><h3>Markets</h3><div id="sMk">${skeleton(3)}</div></div>
    ${rivalTickerList().length ? `<div class="sc"><h3>Your rivals today</h3><div id="sRiv">${skeleton(4)}</div><p class="meta" id="sRivT"></p></div>` : ""}
    <div class="sc"><h3>Coming up</h3><div id="sCal">${skeleton(2)}</div><a class="sc-more" href="#rates">Rates Board →</a></div>
  </aside></div>`;
};

// ---------- laptop layout ----------
const WIDE = matchMedia("(min-width: 1100px)");
const isWide = () => WIDE.matches;
// The story's own picture, found by /api/img. Removed quietly if there is none.
// The story's own picture, found by /api/img. If there is none (or it's a logo or an odd shape), the company's
// or publisher's logo is shown on a tinted tile instead, so no story is left with a blank space.
const picSite = it => (it.company && it.ci != null ? (watchList()[it.ci] || {}).site : "") || titleSite(it.title) || it.site || "";
const pic = (it, cls) => {
  const site = picSite(it), fb = `<span class="pic-fb">${site ? `<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(site)}&sz=128" alt="" width="48" height="48" loading="lazy" onerror="this.remove()">` : ""}<b>${esc(it.source || "")}</b></span>`;
  const bad = "this.parentNode.classList.add('nopic');this.remove()";
  return /^https:\/\//.test(it.link || "") ? `<span class="pic ${cls}">${fb}<img class="pic-img" src="/api/img?u=${encodeURIComponent(it.link)}&t=${encodeURIComponent(W.cleanTitle(it.title).slice(0, 150))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="if(this.naturalWidth<300||this.naturalWidth/this.naturalHeight<1.25||this.naturalWidth/this.naturalHeight>2.6){${bad}}" onerror="${bad}"></span>` : `<span class="pic ${cls} nopic">${fb}</span>`;
};
const CUR = { AUD: "A$", USD: "$", EUR: "€", INR: "₹", GBP: "£", CHF: "CHF ", HKD: "HK$", CNY: "¥", JPY: "¥", SGD: "S$", CAD: "C$" };
const priceTxt = q => /^\^/.test(q.symbol || "") ? fmt(q.price) : q.currency === "GBp" ? `${fmt(q.price, 0)}p` : `${CUR[q.currency] || ""}${fmt(q.price)}`;
function sideRow(s, n, q, site) {
  if (!q || q.price == null) return "";
  const up = (q.pct || 0) >= 0;
  return `<button class="sq" data-act="stock" data-s="${esc(s)}" data-n="${esc(n)}">${site ? logo(site, 18) : ""}<span class="sq-n">${esc(n)}</span><b>${esc(priceTxt(q))}</b><em class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${fmt(Math.abs(q.pct || 0))}%</em></button>`;
}
const SIDE_MK = [["^NSEI", "Nifty 50"], ["^BSESN", "Sensex"], ["INR=X", "USD / INR"], ["BZ=F", "Brent crude"], ["GC=F", "Gold"]];
let sideTimer = null;
async function fillSide(force) {
  if (!$("sMk")) { clearInterval(sideTimer); sideTimer = null; return; }
  const riv = rivalTickerList();
  const [mk, rq] = await Promise.all([fetchQuotes(SIDE_MK.map(x => x[0]), force).catch(() => []), riv.length ? fetchQuotes(riv.map(x => x[0]), force).catch(() => []) : []]);
  const box = $("sMk"); if (!box) return;
  box.innerHTML = SIDE_MK.map(([s, n]) => sideRow(s, n, mk.find(q => q.symbol === s))).join("") || `<p class="meta">Prices unavailable right now.</p>`;
  if ($("sRiv")) {
    $("sRiv").innerHTML = riv.map(([s, n]) => sideRow(s, n, rq.find(q => q.symbol === s), ((profile.watch || []).find(c => c.ticker === s) || {}).site || (s === profile.company_ticker ? siteFor(profile.company) : ""))).join("") || `<p class="meta">Prices unavailable right now.</p>`;
    const priv = privateRivals();
    $("sRivT").textContent = `${priv.length ? `Private, not listed: ${priv.join(", ")}. ` : ""}Live prices, ${new Date().toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. Tap one for its chart.`;
  }
  if (!sideTimer) sideTimer = setInterval(() => fillSide(true), 60000);
}
// Dates for "Coming up": the next decision of each central bank, from the checked rates file.
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function nextDate(txt) {
  const m = String(txt || "").match(/(late|mid|early|~)?\s*(\d{1,2})?(?:\s*[–-]\s*(\d{1,2}))?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{4})/i);
  if (!m) return null;
  const mo = MON[m[4].toLowerCase()], last = new Date(Date.UTC(+m[5], mo + 1, 0)).getUTCDate();
  const day = m[3] || m[2] || ({ late: last, mid: 15, early: 10 }[String(m[1] || "").toLowerCase()] || 15);
  return Date.UTC(+m[5], mo, +day);
}
const shortDate = txt => String(txt).replace(/^.*?((?:late|mid|early|~)?\s*\d{0,2}(?:\s*[–-]\s*\d{1,2})?\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))[a-z]*\s+\d{4}.*$/i, "$1").replace(/^~\s*/, "~").replace(/^\w/, c => c.toUpperCase()).trim();
async function fillCal() {
  const box = $("sCal"); if (!box) return;
  const r = await getJSON("/data/rates.json").catch(() => null);
  if (!$("sCal")) return;
  const today = Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const groups = new Map();
  (r && r.banks || []).forEach(b => { const t = nextDate(b.next); if (t == null || t < today) return; const k = shortDate(b.next); const g = groups.get(k) || { t, k, banks: [] }; g.banks.push(b.short); groups.set(k, g); });
  const rows = [...groups.values()].sort((a, b) => a.t - b.t).slice(0, 4);
  box.innerHTML = rows.length ? rows.map(g => `<a class="cal" href="#rates"><b>${esc(g.k)}</b><span>${esc(g.banks.join(" and "))} rate decision</span></a>`).join("") : `<p class="meta">No dates in the next few weeks.</p>`;
}
// Sidebar: always in view on a laptop, and folds down to icons.
const SI = { front: "M4 5h12v14H6a2 2 0 0 1-2-2V5Zm12 4h4v8a2 2 0 0 1-2 2h-2M7 9h6M7 12h6M7 15h4", markets: "M4 19h16M6 15l4-5 3 3 5-7", prep: "M8 4h8l1 3H7l1-3Zm-2 3h12v13H6zM9 11h6M9 14h6M9 17h3", ask: "M5 5h14v10H10l-5 4V5Zm4 4h6M9 12h4",
  desks: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  rivals: "M12 4 4 8l8 4 8-4-8-4ZM4 12l8 4 8-4M4 16l8 4 8-4", people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 8a5 5 0 0 1 10 0M16 5a3 3 0 0 1 0 6m2 8a5 5 0 0 0-3-4.6",
  industry: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10", economy: "M12 3v18M16 7H10a2.5 2.5 0 0 0 0 5h4a2.5 2.5 0 0 1 0 5H8",
  tech: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4", city: "M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11Zm0-9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  earnings: "M5 20V10M10 20V4M15 20v-8M20 20V7", rates: "M19 5 5 19M7 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  world: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.5-2.6-3.5-5.6-3.5-9s1-6.4 3.5-9Z", deals: "M7 7h13l-3-3M17 17H4l3 3",
  expansion: "M4 20h16M6 20V9l6-4 6 4v11M10 20v-5h4v5", reports: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  lens: "M4 6h16M7 12h10M10 18h4", profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0" };
const svgI = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
function renderSide(tab) {
  const side = $("side"); side.hidden = !profile || route === "setup" || route === "manual";
  if (side.hidden) return;
  const cur = route.startsWith("desk-") ? route.slice(5) : route === "watch" ? "rivals" : route;
  const a = (href, id, name, big) => `<a href="${href}" class="${big ? "big" : ""}" title="${esc(name)}"${cur === id || (big && tab === id && !["desks"].includes(id)) ? ' aria-current="page"' : ""}>${svgI(SI[id])}<span>${esc(name)}</span></a>`;
  const desks = [["#watch", "rivals", "Rivals"], ["#desk-people", "people", "People & Moves"], ["#desk-industry", "industry", "Your Industry"], ["#desk-economy", "economy", "Economy & Markets"], ["#desk-tech", "tech", "Tech & AI"], ["#desk-city", "city", profile.city || "Your City"]];
  const tools = [["#earnings", "earnings", "Company Financials"], ["#rates", "rates", "Rates Board"], ["#world", "world", "World Map"], ["#deals", "deals", "Deals"], ["#expansion", "expansion", "Expansions"], ["#reports", "reports", "Reports"]];
  $("sideLinks").innerHTML = [["#front", "front", "Front"], ["#markets", "markets", "Markets"], ["#prep", "prep", "Prep"], ["#ask", "ask", "Ask"]].map(x => a(x[0], x[1], x[2], true)).join("")
    + `<a href="#desks" class="side-h"${route === "desks" ? ' aria-current="page"' : ""}>Desks</a><i class="side-sep"></i>` + desks.map(x => a(...x)).join("")
    + `<div class="side-h">Tools</div><i class="side-sep"></i>` + tools.map(x => a(...x)).join("");
  $("sideFoot").innerHTML = (team ? `<button data-side="profile" title="${esc(team.name)}">${svgI(SI.people)}<span>${esc(team.name)} · ${(team.members || []).length}</span></button>` : "") + `
    <button data-side="theme" title="Light or dark">${$("themeBtn").innerHTML}<span>Light or dark</span></button>
    <button data-side="profile" title="Your profile"${route === "profile" ? ' aria-current="page"' : ""}><b class="side-av">${esc(initials(profile))}</b><span>${esc(profile.name || "Your profile")}</span></button>`;
  $("sideDate").textContent = P.today();
}
function setSideMin(min) {
  document.documentElement.classList.toggle("side-min", min);
  const t = $("sideTog"), l = min ? "Expand sidebar" : "Collapse sidebar";
  t.setAttribute("aria-label", l); t.title = l;
  t.innerHTML = svgI(min ? "M9 6l6 6-6 6M4 4v16" : "M15 6l-6 6 6 6M20 4v16");
}

async function fillFront(force) {
  const box = $("frontNews"); if (!box) return;
  fillTape(force);
  let secs;
  try { [secs] = await Promise.all([frontSections(force), loadNewsroom()]); } catch { secs = []; }
  if (!$("frontNews")) return;
  frontCache = secs.flatMap(x => x.items);
  if (!frontCache.length) { box.innerHTML = `<p class="empty">Couldn't load headlines just now. Check your connection, then <button class="linkbtn" data-act="refresh">try again</button>.</p>`; return; }
  await loadLeaders();
  if (!$("frontNews")) return;
  trending = findTrending(frontCache);
  frontSecs = secs; frontFilter = "";
  renderFront();
  fillQuick(secs);
}
// A few lines, no more: what the rivals did, what moved in the market, what happened in the industry, what's next.
async function fillQuick(secs) {
  const box = $("quick"); if (!box) return;
  const recent = 3 * 864e5, get = id => ((secs.find(x => x.id === id) || {}).items || []).filter(i => Date.now() - (i.time || 0) < recent);
  const riv = get("rivals").sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 2), ind = get("industry").slice(0, 2);
  const tick = rivalTickerList(), me = profile.company_ticker;
  const [qs, r] = await Promise.all([fetchQuotes([...new Set([...(me ? [me] : []), ...tick.map(x => x[0])])]).catch(() => []), getJSON("/data/rates.json").catch(() => null)]);
  if (!$("quick")) return;
  const line = (k, html) => `<li><b class="q-k">${k}</b><span>${html}</span></li>`, hl = it => `<a href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(it.title)))}</a>`;
  const mine = qs.find(q => q.symbol === me), others = qs.filter(q => q.symbol !== me && q.pct != null).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  const pc = q => `<span class="${q.pct >= 0 ? "up" : "down"}">${q.pct >= 0 ? "+" : "−"}${fmt(Math.abs(q.pct))}%</span>`;
  const nm = q => esc(((tick.find(x => x[0] === q.symbol) || [])[1]) || q.symbol);
  const today = Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const next = r && r.banks.map(b => ({ b, t: nextDate(b.next) })).filter(x => x.t != null && x.t >= today).sort((a, b) => a.t - b.t)[0];
  box.innerHTML = [
    riv.length ? line("Rivals", riv.map(hl).join("; ")) : "",
    mine || others.length ? line("Shares", `${mine ? `${esc(profile.company)} ${pc(mine)} today` : ""}${mine && others.length ? "; " : ""}${others.length ? `biggest rival move: ${nm(others[0])} ${pc(others[0])}` : ""}.`) : "",
    ind.length ? line("Industry", ind.map(hl).join("; ")) : "",
    next ? line("Next", `${esc(next.b.short)} rate decision ${esc(shortDate(next.b.next))}; now ${esc(next.b.rate)}.`) : ""
  ].join("") || `<li class="meta">Quiet so far today.</li>`;
}
// Front page, built the way the big news sites do it: a trending bar, one lead story with its other coverage,
// sections with a featured story and a grid below, and a "Latest" rail with times.
let frontSecs = [], frontFilter = "";
const DESK_TINT = { top: "var(--accent)", rivals: "#8a1f2b", people: "#6b4e9b", industry: "#1f6b6b", economy: "#1f4e8a", tech: "#8a5a12", city: "#5a5a5a" };
const ageTxt = t => { const m = Math.round((Date.now() - (t || 0)) / 6e4); return m < 60 ? `${Math.max(1, m)} min` : m < 1440 ? `${Math.round(m / 60)} hr` : `${Math.round(m / 1440)} d`; };
function renderFront() {
  const box = $("frontNews"); if (!box) return;
  const f = frontFilter.toLowerCase(), has = it => !unwanted(it) && (!f || it.title.toLowerCase().includes(f));
  let secs = frontSecs.map(x => ({ ...x, items: x.items.filter(has) }));
  const all = secs.flatMap(x => x.items.map(it => ({ ...it, secId: x.id, secTitle: x.title })));
  // The lead is the story the most outlets are covering in the last 12 hours, so it really is the biggest one.
  const fresh = all.filter(i => (i.time || 0) > Date.now() - 12 * 36e5);
  // Share-price chatter is never the lead, and syndicated copies of one rival press release don't count as big coverage.
  const leadable = i => !/\b(stock|shares?)\b.*\b(underperform|outperform|falls?|rises?|gains?|slips?|jumps?)/i.test(i.title) && i.cat !== "market";
  const weight = i => (i.more || []).length + (i.secId === "top" ? 3 : i.secId === "rivals" ? -2 : 0);
  const cands = (fresh.length ? fresh : all).filter(leadable);
  const lead = [...(cands.length ? cands : all)].sort((a, b) => weight(b) - weight(a) || (b.time || 0) - (a.time || 0))[0];
  if (lead) secs = secs.map(x => ({ ...x, items: x.items.filter(i => i.link !== lead.link) }));
  const lw = lead ? storyWords(lead.title) : null;
  const related = lead ? all.filter(i => i.link !== lead.link && [...storyWords(i.title)].filter(w => lw.has(w)).length >= 2).slice(0, 3) : [];
  $("trend").innerHTML = trending.length ? `<b>Trending</b>${trending.map(t => `<button data-act="trend" data-t="${esc(t)}" aria-pressed="${frontFilter === t}">${esc(t)}</button>`).join("")}${frontFilter ? `<button data-act="trend" data-t="" class="clr">Show all ×</button>` : ""}` : "";
  $("frontLead").innerHTML = lead ? leadHtml(lead, related) : "";
  box.innerHTML = (!(profile.priorities || []).length && !profile.sample && !frontFilter ? `<div class="note ask-prio" style="margin-top:0"><b>What are you working on right now?</b> A new lab, a deal, a market? Add it and Dossier gives it its own section and tracks who you're up against. <a href="#profile">Add it</a></div>` : "") + (frontFilter ? `<p class="meta">Showing stories about <b>${esc(frontFilter)}</b>.</p>` : "") + secs.filter(sec => sec.items.length || (sec.failed && !f)).map(sec => `
    <section class="fsec" aria-labelledby="fs-${sec.id}" style="--dc0:${DESK_TINT[sec.id] || "var(--accent)"}">
      <div class="sec-h"><h3 id="fs-${sec.id}"><a href="${deskHref(sec.id)}">${esc(sec.title)}<span aria-hidden="true"> ›</span></a></h3></div>
      ${sec.items.length ? `${featHtml(sec.items[0])}${sec.items.length > 1 ? `<ul class="stories grid2">${sec.items.slice(1).map(it => storyLi(it, true, false, false)).join("")}</ul>` : ""}` : `<p class="empty">Couldn't reach the news feed for this section. <button class="linkbtn" data-act="refresh">Try again</button></p>`}
    </section>`).join("")
    + `<p class="meta front-upd" style="margin-top:8px">Updated ${esc(timeAgo(Date.now()))}. ${esc(liveStats())}</p>`
    + (() => { const s = learnSuggest(), n = s.drop.length + s.add.length; return n ? `<p class="note">Dossier has ${n} suggestion${n > 1 ? "s" : ""} from what you read and hide. <a href="#profile">Review</a></p>` : ""; })();
  const rail = $("sLatest");
  if (rail) rail.innerHTML = frontCache.filter(it => !unwanted(it)).sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 8).map(it => `<li><time class="${Date.now() - (it.time || 0) < 36e5 ? "tnew" : ""}">${esc(ageTxt(it.time))}</time><a href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(it.title)))}</a></li>`).join("");
}
function featHtml(it) {
  const i = reg(it), age = Date.now() - (it.time || 0);
  return `<article class="feat" data-l="${esc(it.label || it.deskName || "")}">${pic(it, "feat-img")}<div class="feat-txt">
    <div class="kicker">${esc(it.deskName || it.label || "")}${it.why ? ` <span class="tag">${esc(it.why)}</span>` : ""}</div>
    <h3><a href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(it.title)))}</a></h3>
    <div class="row"><span class="meta src-l">${it.site ? logo(it.site, 16) : ""}${esc(it.source)} · <span class="${age < 36e5 ? "tnew" : ""}">${esc(timeAgo(it.time))}</span>${(it.more || []).length ? ` · ${it.more.length + 1} outlets` : ""}</span><button class="why" data-act="story" data-i="${i}">${forUs()} →</button></div>
  </div></article>`;
}
let frontCache = [];
// The industry brief: rivals' most relevant stories, the industry desk, and rival share moves.
async function briefNow(btn) {
  const was = btn.textContent; btn.disabled = true; btn.textContent = "Gathering the latest…";
  const hasWatch = watchList().length;
  const [w, ind, moves] = await Promise.all([
    hasWatch ? fetchWatch().catch(() => null) : null,
    fetchDesk("industry").catch(() => null),
    hasWatch ? rivalMoves(30).catch(() => []) : []
  ]);
  btn.disabled = false; btn.textContent = was;
  const rivalItems = w ? [...w.items].sort((a, b) => b.score - a.score || (b.time || 0) - (a.time || 0)).slice(0, 12) : frontCache.filter(i => i.desk === "people");
  const items = [...rivalItems, ...(ind ? deskItems(ind).slice(0, 6) : [])];
  launch(P.brief(profile, forPrompt(items), prefs.len, moves.filter(m => !m.own)), `Your ${P.LENGTHS[prefs.len].label.toLowerCase()} industry brief`);
}
// How much live data the page is built from right now.
function liveStats() {
  const keys = Object.keys(memo).filter(k => k.startsWith(CACHE_V + "desk:"));
  const items = keys.flatMap(k => deskItems(memo[k]));
  const srcs = new Set(items.map(i => i.source)), searchesN = keys.reduce((n, k) => n + memo[k].groups.length, 0);
  return items.length ? `Built from ${items.length} live headlines from ${srcs.size} publishers across ${searchesN} searches.` : "";
}

const tapeList = () => [["^NSEI", "Nifty 50"], ["^BSESN", "Sensex"], ["^NSEBANK", "Bank Nifty"], ["INR=X", "USD/INR"], ["BZ=F", "Brent"], ["GC=F", "Gold"],
  ["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^N225", "Nikkei"], ["^HSI", "Hang Seng"], ["^TNX", "US 10Y"], ...(profile ? profile.stock_tickers.map(t => [t, t.replace(/\.(NS|BO)$/, "")]) : [])].slice(0, 16);
let tapePrev = {}, tapeTimer = null;
async function fillTape(force) {
  const track = $("tapeTrack"); if (!track) { clearInterval(tapeTimer); tapeTimer = null; return; }
  const list = tapeList();
  try {
    const qs = await fetchQuotes(list.map(x => x[0]), force);
    if (!$("tapeTrack")) return;
    const html = list.map(([s, n]) => {
      const q = qs.find(x => x.symbol === s) || {};
      if (q.price == null) return "";
      const up = (q.pct || 0) >= 0, was = tapePrev[s], flash = was != null && was !== q.price ? (q.price > was ? " flash-up" : " flash-down") : "";
      tapePrev[s] = q.price;
      return `<span class="tq${flash}"><b>${esc(n)}</b><span>${fmt(q.price)}${s === "^TNX" ? "%" : ""}</span><em class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${fmt(Math.abs(q.pct || 0))}%</em>${spark((q.spark || []).slice(-20), up)}</span>`;
    }).join("");
    track.innerHTML = html + html;
    track.style.setProperty("--dur", `${Math.max(30, list.length * 6)}s`);
  } catch {}
  if (!tapeTimer) tapeTimer = setInterval(() => fillTape(true), 60000);
}

async function fillStrip(force) {
  const box = $("strip"); if (!box) return;
  try {
    const qs = await fetchQuotes(MARKETS.slice(0, 5).map(m => m[0]), force);
    if (!$("strip")) return;
    box.innerHTML = MARKETS.slice(0, 5).map(([s, n]) => {
      const q = qs.find(x => x.symbol === s) || {};
      return `<a class="tick" href="#markets" style="text-decoration:none"><b>${esc(n)}</b><span>${q.price != null ? fmt(q.price) : "–"}</span> ${q.price != null ? chg(q) : ""}</a>`;
    }).join("");
  } catch { box.innerHTML = `<div class="tick"><b>Markets</b><span class="meta">unavailable right now</span></div>`; }
}

PAGES.desks = () => `
  <div class="page-head"><div class="kicker">Desks</div><h2>Every corner of your world</h2>
  <p class="lede">Six desks, searched fresh when you open them. Each story appears in one desk only.</p></div>
  <ul class="desklist">
    ${[...DESKS].sort((x, y) => role(profile.lensRole).desks.indexOf(x.id) - role(profile.lensRole).desks.indexOf(y.id)).map(d => `<li><a href="${deskHref(d.id)}"><span class="kicker">${esc(d.kicker)}</span><b>${esc(d.id === "city" ? profile.city || d.name : d.name)}</b><small>${esc(d.id === "rivals" ? `${watchList().length || "Your"} rivals: ${d.blurb.charAt(0).toLowerCase()}${d.blurb.slice(1)}` : d.blurb)}</small><i aria-hidden="true">→</i></a></li>`).join("")}
  </ul>
  <div class="section-title"><h3>Tools</h3></div>
  <ul class="desklist">${TOOLS.map(t => `<li><a href="#${t[0]}"><span class="kicker">${esc(t[1])}</span><b>${esc(t[2])}</b><small>${esc(t[3])}</small><i aria-hidden="true">→</i></a></li>`).join("")}</ul>${foot()}`;

const TOOLS = [
  ["earnings", "Results", "Company Financials", "Revenue, EBITDA, margins and growth, latest quarter."],
  ["rates", "Central banks", "Rates Board", "Policy rates, last move and next meeting, from the banks themselves."],
  ["world", "Geography", "World Map", "Tap a region for its news, markets and a briefing."],
  ["deals", "M&A", "Deals & Valuations", "This week's biggest acquisitions and funding rounds, by size."],
  ["expansion", "Expansion", "Expansions & GCCs", "New GCCs, offices, plants and data centres, and where they're going."],
  ["reports", "Reports", "Board, Finance, Expansion, M&A, Talent", "Ready-made reports from today's data, with charts."]
];

function deskPage(id) {
  const d = DESKS.find(x => x.id === id);
  if (!d) return PAGES.desks();
  return `
  <p class="meta"><a href="#desks" class="linkbtn">← All desks</a></p>
  <div class="page-head"><div class="kicker">${esc(d.kicker)}</div><h2>${esc(id === "city" ? profile.city || d.name : d.name)}</h2>
  <p class="lede">${esc(d.blurb)}</p></div>
  <div class="btnrow" style="margin-top:16px"><button class="btn" data-act="desk" data-id="${id}">Brief me on this desk</button></div>
  <div id="deskNews">${skeleton(6)}</div>
  ${foot()}`;
}

// Logos: each company's own site icon, fetched through Google's public favicon service. Hidden if missing.
const logo = (site, px = 22) => site ? `<img class="logo" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(site)}&sz=${px > 32 ? 128 : 64}" width="${px}" height="${px}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : "";
// The website for a company name: from Competitor Watch first, then the checked list.
function siteFor(name) {
  const n = String(name || "").toLowerCase().replace(/\b(limited|ltd|group|global|scientific|laboratories|inc|plc|sa|ag)\b\.?/g, "").trim();
  if (!n) return "";
  const w = (profile.watch || []).find(c => c.site && W.names(c).some(x => { const k = x.toLowerCase(); return k === n || k.startsWith(n + " ") || n.startsWith(k + " ") || n.startsWith(k); }));
  if (w) return w.site;
  const sites = (leaders && leaders.sites) || {};
  return sites[n] || Object.entries(sites).find(([k]) => n.startsWith(k + " ") || k.startsWith(n + " "))?.[1] || "";
}
// Leaders of the reader's rivals and the regulators of their field, checked and kept in data/leaders.json.
let leaders = null;
async function keyPeople() {
  await loadLeaders();
  const biz = [profile.industry, ...(profile.sector_keywords || []), profile.company].join(" ").toLowerCase();
  const key = n => String(n || "").toLowerCase().replace(/\b(limited|ltd|group|global|scientific|laboratories|labs|inc|plc|sa|ag)\b\.?/g, "").trim();
  // Whole-word match only: "ALS" must not match "Alstom".
  const find = n => { const k = key(n); if (!k) return []; return leaders.companies[k] || Object.entries(leaders.companies).find(([c]) => k.startsWith(c + " ") || c.startsWith(k + " "))?.[1] || []; };
  const out = [], seen = new Set((profile.people || []).map(x => x.split("(")[0].trim().toLowerCase()));
  const add = ([name, org, role], why) => { const k = name.toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push({ name, org, role, why }); };
  find(profile.company).forEach(x => add(x, "Your company"));
  watchList().forEach(c => W.names(c).forEach(n => find(n).forEach(x => add(x, "Rival"))));
  (profile.competitors || []).forEach(n => find(n).forEach(x => add(x, "Rival")));
  leaders.fields.filter(f => new RegExp(f.match).test(biz)).forEach(f => f.people.forEach(x => add(x, "Your field")));
  return out;
}
// Key people are tracked automatically; the reader can remove any of them or add their own.
const MUTE = "dossier.muted.v1";
const muted = () => { try { return new Set(JSON.parse(localStorage.getItem(MUTE) || "[]")); } catch { return new Set(); } };
const pname = x => String(x).split("(")[0].trim().toLowerCase();
async function trackedPeople() {
  const off = muted(), seen = new Set(), out = [];
  const add = x => { const k = pname(x); if (!k || off.has(k) || seen.has(k)) return; seen.add(k); out.push(x); };
  (profile.people || []).forEach(add);
  (await keyPeople().catch(() => [])).forEach(x => add(`${x.name} (${x.org})`));
  return out.slice(0, MAX_PEOPLE);
}
function resetPeopleNews() { Object.keys(memo).filter(k => k.endsWith("desk:people")).forEach(k => delete memo[k]); try { sessionStorage.removeItem(`${CACHE_V}desk:people`); } catch {} }
async function fillTrack() {
  const box = $("trackList"); if (!box) return;
  const key = await keyPeople().catch(() => []), list = await trackedPeople(), off = [...muted()];
  const info = new Map(key.map(x => [x.name.toLowerCase(), x]));
  const sum = $("trackSum"); if (sum) sum.textContent = `Tracking ${list.length} people · add or remove`;
  box.innerHTML = `<ul class="kp">${list.map(x => { const k = info.get(pname(x)), org = (x.match(/\(([^)]*)\)/) || [])[1] || "";
      return `<li>${logo(siteFor(org), 28)}<div><b>${esc(x.split("(")[0].trim())}</b><span>${esc(k ? `${k.role}, ${k.org}` : org || "Added by you")}</span></div>
      <button class="kp-x" data-act="untrack" data-who="${esc(x)}" aria-label="Stop tracking ${esc(x)}">×</button></li>`; }).join("")}</ul>
    ${off.length ? `<p class="note">${off.length} removed. <button class="linkbtn" data-act="unmute">Bring them back</button></p>` : ""}`;
}
function follow(list) {
  const m = muted(); list.forEach(x => m.delete(pname(x))); try { localStorage.setItem(MUTE, JSON.stringify([...m])); } catch {}
  const have = new Set((profile.people || []).map(x => x.toLowerCase()));
  const ppl = [...(profile.people || []), ...list.filter(x => !have.has(x.toLowerCase()))].slice(0, MAX_PEOPLE);
  setProfile({ ...profile, people: ppl });
  resetPeopleNews();
  return ppl;
}

function peopleBlock() {
  return `<details class="track"><summary id="trackSum">Who we track · add or remove</summary>
    <p class="note" style="margin-top:6px">Leaders of your rivals and the regulators in your field are tracked automatically. Remove anyone with ×, or add your own below.</p>
    <div id="trackList">${skeleton(3)}</div>
    <form id="peopleForm" novalidate>
      <label class="f" for="addPeople">Add people, as Name (Company)</label>
      <textarea class="in" id="addPeople" style="min-height:64px" placeholder="e.g. Radhika Gupta (Edelweiss AMC)"></textarea>
      <div class="err" id="peopleErr" role="alert"></div>
      <div class="btnrow"><button class="btn small" type="submit">Add</button><button class="btn small ghost" type="button" data-act="keypeople">Ask my AI who else</button></div>
    </form></details>`;
}

async function fillDesk(id, force) {
  const box = $("deskNews"); if (!box) return;
  let res, owned = new Set();
  try { [res, owned] = await Promise.all([fetchDesk(id, force), claimedBefore(id).catch(() => new Set())]); } catch { res = { groups: [] }; }
  if (!$("deskNews")) return;
  // Stories that belong to a higher desk are shown there, not repeated here.
  // Stories a higher desk already shows are left out here, but a section never loses all its stories to that rule.
  res = { ...res, groups: res.groups.map(g => { const left = g.items.filter(it => !owned.has(hkey(it.title))); return { ...g, items: left.length ? left : g.items }; }) };
  deskCache[id] = res;
  // People with no news this month are listed once at the end, not as empty sections.
  const quiet = res.groups.filter(g => g.person && !g.items.length && !g.error).map(g => g.label);
  // Only sections with news are shown; a search that found nothing just isn't listed.
  const terms = followTerms();
  const shown = res.groups.filter(g => g.items.length || (g.error && !res.groups.some(x => x.items.length))).map(g => ({ ...g, items: sinkTired(g.items, terms) })).sort((a, b) => bySection(a.label, b.label));
  box.innerHTML = shown.map(g => `
    <div class="section-title"><h3>${esc(g.label)}</h3>${g.person ? `<button data-act="person" data-who="${esc(g.person)}">What are they up to?</button>` : ""}</div>
    ${g.items.length ? (() => { const cap = g.person ? 3 : 4; return `<ul class="stories">${g.items.map((it, k) => storyLi(it, false, k >= cap, isWide() && k === 0)).join("")}</ul>${g.items.length > cap ? `<button class="linkbtn" data-act="more">Show ${g.items.length - cap} more</button>` : ""}`; })()
      : `<p class="empty">Couldn't reach the news feed. <button class="linkbtn" data-act="refresh">Try again</button></p>`}`).join("")
    + (quiet.length ? `<p class="note">No news this month about ${esc(quiet.join(", "))}.</p>` : "")
    + (shown.length ? "" : `<p class="empty">Nothing new on this desk right now. Try <button class="linkbtn" data-act="refreshall">Refresh</button> in a little while.</p>`);
}
const deskCache = {};

PAGES.markets = () => `
  <div class="page-head"><div class="kicker">Markets</div><h2>The numbers that matter</h2>
  <p class="lede">Indices, the rupee, oil and gold${rivalTickerList().length ? ", plus every listed rival" : ""}${profile.stock_tickers.length ? " and your watchlist" : ""}.</p></div>
  <p class="meta tape-note"><span class="pulse-dot"></span>Live prices, refreshed every minute. Tap any one for its chart.</p>
  <div class="btnrow" style="margin-top:16px"><button class="btn" data-act="marketsai">Explain today's markets for me</button></div>
  <div class="section-title"><h3>Benchmarks</h3></div><div id="mBench" class="mk-tiles">${skeleton(5)}</div>
  ${rivalTickerList().length ? `<div class="section-title"><h3>Your rivals</h3><a href="#watch">Competitor Watch →</a></div><div id="mRivals" class="mk-tiles">${skeleton(5)}</div>` : ""}
  ${profile.stock_tickers.length ? `<div class="section-title"><h3>Your watchlist</h3><a href="#profile">Edit</a></div><div id="mWatch" class="mk-tiles">${skeleton(3)}</div>` : ""}
  <p class="note">Prices from Yahoo Finance and may be delayed by 15 minutes or more. One-month trend shown. Not investment advice.</p>${foot()}`;

let lastQuotes = [];
// ---------- stock detail sheet ----------
const RANGE_LABELS = [["1d", "1D"], ["5d", "5D"], ["1mo", "1M"], ["6mo", "6M"], ["1y", "1Y"], ["5y", "5Y"]];
const RANGE_NAME = { "1d": "today", "5d": "5 days", "1mo": "1 month", "6mo": "6 months", "1y": "1 year", "5y": "5 years" };
let stockSym = "", stockName = "", stockRange = "1y", stockData = null;
const dstr = t => t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
// How a point's time reads for this range: clock time intraday, day and time for 5 days, a date otherwise.
const tstr = (t, range) => !t ? "" : range === "1d" ? new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
  : range === "5d" ? new Date(t).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : dstr(t);
function openStock(sym, name) {
  stockSym = sym; stockName = name || sym; stkShape = null; stk = null;
  openSheet(`<div class="stk-head"><div><h3 id="sheetTitle">${esc(stockName)}</h3><p class="sub" id="stkSub">${esc(sym)}</p></div></div>
    <div class="seg stk-seg" role="group" aria-label="Period" id="stkSeg">${RANGE_LABELS.map(([r, l]) => `<button data-sact="stockrange" data-r="${r}" aria-pressed="${stockRange === r}">${l}</button>`).join("")}</div>
    <div id="stkBody" class="stk-body">${skeleton(4)}</div>
    <a class="btn ghost block" style="margin-top:18px" href="https://finance.yahoo.com/quote/${encodeURIComponent(sym)}" target="_blank" rel="noopener">Open in Yahoo Finance →</a>`);
  loadStock().then(() => prefetchStock(sym));
}
// A range bar: where today's price sits between a low and a high.
function rangeBar(lo, hi, now) {
  if (lo == null || hi == null || hi <= lo) return "";
  const at = Math.max(0, Math.min(100, ((now - lo) / (hi - lo)) * 100));
  return `<div class="rbar"><i style="left:${at.toFixed(1)}%"></i></div><div class="rbar-l"><span>${fmt(lo)}</span><span>${fmt(hi)}</span></div>`;
}
// Each period's prices are kept for a short while, and the other periods are fetched in the background,
// so switching 1D, 5D, 1M and the rest swaps the chart in place instead of blanking and reloading.
const stockMem = new Map();
function stockFetch(sym, range) {
  const k = sym + "|" + range, hit = stockMem.get(k), ttl = range === "1d" || range === "5d" ? 60e3 : 600e3;
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  const p = getJSON(`/api/quotes?s=${encodeURIComponent(sym)}&range=${range}`).catch(() => ({ error: "offline" }));
  stockMem.set(k, { at: Date.now(), p });
  p.then(d => { if (d && d.error) stockMem.delete(k); });
  return p;
}
function prefetchStock(sym) {
  RANGE_LABELS.forEach(([r], i) => setTimeout(() => { if (sym === stockSym) stockFetch(sym, r); }, 300 + i * 150));
}
async function loadStock() {
  const box = $("stkBody"); if (!box) return;
  const sym = stockSym, range = stockRange;
  const p = stockFetch(sym, range);
  // Keep the current chart on screen, dimmed, until the new period arrives.
  const t = setTimeout(() => box.classList.add("stk-busy"), 250);
  const d = await p;
  clearTimeout(t);
  if (!$("stkBody") || sym !== stockSym || range !== stockRange) return;
  box.classList.remove("stk-busy");
  if (d.error || !Array.isArray(d.points) || !d.points.length) { stkShape = null; stk = null; box.innerHTML = `<p class="empty">No price history for this period right now. Try another period, or open Yahoo Finance below.</p>`; return; }
  stockData = d;
  $("stkSub").textContent = [d.symbol, d.exchange, d.currency].filter(Boolean).join(" · ");
  const pts = d.points, W_ = 640, H = 220, padT = 12, padB = 8;
  const vs = pts.map(p => p[1]).concat(range === "1d" && d.base ? [d.base] : []);
  const mn = Math.min(...vs), mx = Math.max(...vs);
  // Intraday and 5-day charts are spaced by trading sample, so nights and weekends don't leave gaps.
  const byIndex = range === "1d" || range === "5d";
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  const x = (p, i) => byIndex ? (i / Math.max(1, pts.length - 1)) * W_ : ((p[0] - t0) / ((t1 - t0) || 1)) * W_;
  const y = v => padT + (mx - v) / ((mx - mn) || 1) * (H - padT - padB);
  const up = (d.change || 0) >= 0, col = up ? "var(--up)" : "var(--down)";
  const xy = pts.map((p, i) => [x(p, i), y(p[1])]);
  const baseY = range === "1d" && d.base ? y(d.base) : null;
  const per = range === "1d" ? "Day" : RANGE_NAME[range].replace(/^\w/, c => c.toUpperCase());
  const when = range === "1d" ? "Today, from yesterday's close" : `Over ${RANGE_NAME[range]}`;
  const stats = `
      <div class="st"><span class="st-l">${per} high</span><b>${fmt(d.high && d.high.v)}</b><span class="meta">${esc(tstr(d.high && d.high.t, range))}</span></div>
      <div class="st"><span class="st-l">${per} low</span><b>${fmt(d.low && d.low.v)}</b><span class="meta">${esc(tstr(d.low && d.low.t, range))}</span></div>
      ${d.dayHigh != null ? `<div class="st wide"><span class="st-l">Today's range</span>${rangeBar(d.dayLow, d.dayHigh, d.price)}</div>` : ""}
      ${d.yearHigh != null ? `<div class="st wide"><span class="st-l">52-week range</span>${rangeBar(d.yearLow, d.yearHigh, d.price)}
        ${d.price ? `<span class="meta">${fmt(Math.abs((d.price / d.yearHigh - 1) * 100), 1)}% below the 52-week high</span>` : ""}</div>` : ""}`;
  const chgTxt = `${up ? "▲" : "▼"} ${fmt(Math.abs(d.change || 0))}%`;
  stk = { xy, W_, H, d, range, px: fmt(d.price), chg: chgTxt, cls: `stk-chg ${up ? "up" : "down"}`, when };
  if (!$("stkSvg")) {
    // First draw: build the chart once. Later periods only change its contents.
    box.innerHTML = `
    <div class="stk-top"><span class="px" id="stkPx"></span><span id="stkChg"></span></div>
    <div class="stk-when meta" id="stkWhen"></div>
    <div class="stk-wrap" id="stkWrap">
      <svg class="stk-chart" id="stkSvg" viewBox="0 0 ${W_} ${H}" preserveAspectRatio="none" role="img">
        <defs><linearGradient id="stkFill" x1="0" x2="0" y1="0" y2="1"><stop id="stkS1" offset="0" stop-opacity=".22"/><stop id="stkS2" offset="1" stop-opacity="0"/></linearGradient></defs>
        <line id="stkBase" x1="0" x2="${W_}" class="stk-base" vector-effect="non-scaling-stroke"/>
        <path id="stkArea" fill="url(#stkFill)"/>
        <path id="stkLine" fill="none" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
        <line id="stkX" class="stk-x" x1="0" x2="0" y1="0" y2="${H}" vector-effect="non-scaling-stroke" visibility="hidden"/>
      </svg>
      <span class="stk-dot" id="stkDot" hidden></span>
      <div class="stk-tip" id="stkTip" hidden></div>
    </div>
    <div class="stk-axis meta"><span id="stkA0"></span><span id="stkA1"></span></div>
    <div class="stk-stats" id="stkStats"></div>
    <p class="meta stk-note" id="stkNote"></p>`;
    scrubStock();
  }
  $("stkPx").textContent = stk.px; $("stkChg").className = stk.cls; $("stkChg").textContent = chgTxt; $("stkWhen").textContent = when;
  $("stkSvg").setAttribute("aria-label", `${stockName} price over ${RANGE_NAME[range]}. Touch and drag to read prices.`);
  ["stkS1", "stkS2"].forEach(id => $(id).setAttribute("stop-color", col));
  $("stkLine").setAttribute("stroke", col);
  const bl = $("stkBase"); bl.style.display = baseY == null ? "none" : ""; if (baseY != null) { bl.setAttribute("y1", baseY); bl.setAttribute("y2", baseY); }
  $("stkA0").textContent = tstr(t0, range); $("stkA1").textContent = tstr(t1, range);
  $("stkStats").innerHTML = stats;
  $("stkNote").textContent = `Prices in ${d.currency} from Yahoo Finance; may be delayed. ${d.time ? `Last price ${timeAgo(d.time)}.` : ""}`;
  morphLine(xy, W_, H);
}
// The line glides from the old period's shape to the new one instead of being redrawn.
let stk = null, stkShape = null, stkAnim = 0;
function resample(xy, n) {
  const out = [];
  for (let k = 0; k < n; k++) { const f = (k / (n - 1)) * (xy.length - 1), a = Math.floor(f), b = Math.min(xy.length - 1, a + 1), t = f - a; out.push([xy[a][0] + (xy[b][0] - xy[a][0]) * t, xy[a][1] + (xy[b][1] - xy[a][1]) * t]); }
  return out;
}
function drawShape(pts, W_, H) {
  const line = "M" + pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" L");
  $("stkLine").setAttribute("d", line);
  $("stkArea").setAttribute("d", `M0,${H} L${line.slice(1)} L${W_},${H} Z`);
}
function morphLine(xy, W_, H) {
  cancelAnimationFrame(stkAnim);
  const N = 160, to = resample(xy, N), from = stkShape && !matchMedia("(prefers-reduced-motion: reduce)").matches ? stkShape : null;
  if (!from) { stkShape = to; drawShape(xy, W_, H); return; }
  const start = performance.now(), dur = 320, ease = t => 1 - Math.pow(1 - t, 3);
  const step = now => {
    if (!$("stkLine")) return;
    const t = Math.min(1, (now - start) / dur), e = ease(t);
    stkShape = from.map(([a, b], k) => [a + (to[k][0] - a) * e, b + (to[k][1] - b) * e]);
    if (t < 1) { drawShape(stkShape, W_, H); stkAnim = requestAnimationFrame(step); }
    else { stkShape = to; drawShape(xy, W_, H); }
  };
  stkAnim = requestAnimationFrame(step);
}
// Touch or hover the chart to read the price and date at any point, like the iPhone Stocks app.
function scrubStock() {
  const wrap = $("stkWrap"), svg = $("stkSvg"); if (!wrap) return;
  const px = $("stkPx"), chg = $("stkChg"), when = $("stkWhen"), tip = $("stkTip"), dot = $("stkDot"), vx = $("stkX");
  const show = e => {
    if (!stk) return;
    const { xy, W_, H, d, range } = stk, pts = d.points;
    const r = svg.getBoundingClientRect();
    const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * W_;
    let i = 0, best = Infinity; xy.forEach(([a], k) => { const dd = Math.abs(a - fx); if (dd < best) { best = dd; i = k; } });
    const [a, b] = xy[i], p = pts[i];
    const sx = (a / W_) * r.width, sy = (b / H) * r.height;
    vx.setAttribute("x1", a); vx.setAttribute("x2", a); vx.setAttribute("visibility", "visible");
    dot.hidden = false; dot.style.left = `${sx}px`; dot.style.top = `${r.top - wrap.getBoundingClientRect().top + sy}px`;
    const pct = d.base ? (p[1] / d.base - 1) * 100 : 0;
    tip.hidden = false; tip.textContent = tstr(p[0], range);
    tip.style.left = `${Math.max(50, Math.min(r.width - 50, sx))}px`;
    px.textContent = fmt(p[1]);
    chg.className = `stk-chg ${pct >= 0 ? "up" : "down"}`; chg.textContent = `${pct >= 0 ? "▲" : "▼"} ${fmt(Math.abs(pct))}%`;
    when.textContent = range === "1d" ? `At ${tstr(p[0], range)}, from yesterday's close` : `On ${tstr(p[0], range)}, since ${tstr(pts[0][0], range)}`;
  };
  const hide = () => { vx.setAttribute("visibility", "hidden"); dot.hidden = true; tip.hidden = true; if (stk) { px.textContent = stk.px; chg.textContent = stk.chg; chg.className = stk.cls; when.textContent = stk.when; } };
  svg.addEventListener("pointerdown", e => { svg.setPointerCapture(e.pointerId); show(e); });
  svg.addEventListener("pointermove", e => { if (e.pointerType === "mouse" || e.buttons) show(e); });
  svg.addEventListener("pointerup", e => { if (e.pointerType !== "mouse") hide(); });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("pointercancel", hide);
}
// Listed rivals from Competitor Watch, the reader's own company first.
function rivalTickerList() {
  const l = (profile.watch || []).filter(c => c.ticker).map(c => [c.ticker, W.names(c)[0]]);
  if (profile.company_ticker && !profile.sample) l.unshift([profile.company_ticker, `${profile.company} (you)`]);
  return l;
}
const privateRivals = () => (profile.watch || []).filter(c => !c.ticker).map(c => W.names(c)[0]);
async function fillRivalQuotes(force) {
  const box = $("mRivals"); if (!box) return;
  await fillQuotes(box, rivalTickerList(), force);
  // Privately held rivals have no share price, but still belong in the list.
  if (box.isConnected) box.insertAdjacentHTML("beforeend", (profile.watch || []).filter(c => !c.ticker).map(c => `<div class="mkt priv"><div class="mkt-n">${logo(c.site, 28)}<div><b>${esc(W.names(c)[0])}</b><div class="meta">Private · not listed</div></div></div></div>`).join(""));
}
let mTimer = null;
function fillMarkets(force) {
  if (!$("mBench")) { clearInterval(mTimer); mTimer = null; return; }
  fillQuotes($("mBench"), MARKETS, force); fillRivalQuotes(force);
  if ($("mWatch")) fillQuotes($("mWatch"), profile.stock_tickers.map(t => [t, t]), force, true);
  if (!mTimer) mTimer = setInterval(() => fillMarkets(true), 60000);
}
async function fillQuotes(box, list, force, compact) {
  try {
    const qs = await fetchQuotes(list.map(x => x[0]), force);
    lastQuotes = [...lastQuotes.filter(q => !qs.find(n => n.symbol === q.symbol)), ...qs];
    if (!box.isConnected) return;
    box.innerHTML = list.map(([s, n]) => {
      const q = qs.find(x => x.symbol === s) || { error: "no data" };
      if (q.error || q.price == null) return `<div class="mkt"><div><b>${esc(n)}</b><div class="meta">${esc(s)}</div></div><div class="meta">unavailable</div></div>`;
      const site = ((profile.watch || []).find(c => c.ticker === s) || {}).site || (profile.company_ticker === s ? siteFor(profile.company) : "");
      return `<div class="mkt hasspark tap" role="button" tabindex="0" data-act="stock" data-s="${esc(s)}" data-n="${esc(compact ? (q.name || n) : n)}" aria-label="Details for ${esc(compact ? (q.name || n) : n)}"><div class="mkt-n">${logo(site, 28)}<div><b>${esc(compact ? (q.name || n) : n)}</b><div class="meta">${esc(q.currency)} · ${esc(s)}</div></div></div>
        <div><div class="px">${fmt(q.price)}</div><div class="ch">${chg(q)}</div></div>${spark(q.spark, (q.pct || 0) >= 0)}</div>`;
    }).join("");
  } catch { if (box.isConnected) box.innerHTML = `<p class="empty">Market data is unavailable right now.</p>`; }
}

// ---------- company financials ----------
const BELLWETHERS = ["RELIANCE.NS", "TCS.NS", "INFY.NS", "HDFCBANK.NS", "LT.NS", "BHARTIARTL.NS", "MSFT", "NVDA", "AAPL", "AMZN", "GOOGL", "META"];
let finSet = "mine", finSort = "growth", finRows = [];

function money(v, cur) {
  if (v == null || !isFinite(v)) return "–";
  const neg = v < 0, a = Math.abs(v);
  let s;
  if (cur === "INR") s = a >= 1e7 ? `₹${fmt(a / 1e7, a >= 1e11 ? 0 : 0)} Cr` : `₹${fmt(a, 0)}`;
  else { const sym = cur === "USD" ? "$" : cur === "EUR" ? "€" : cur === "GBP" ? "£" : (cur ? cur + " " : "");
    s = a >= 1e9 ? `${sym}${fmt(a / 1e9, 1)}B` : a >= 1e6 ? `${sym}${fmt(a / 1e6, 0)}M` : `${sym}${fmt(a, 0)}`; }
  return neg ? `−${s}` : s;
}
const pctTxt = v => v == null || !isFinite(v) ? "–" : `${fmt(v, 1)}%`;
const qLabel = (d, per) => { const t = new Date(d + "T00:00:00Z"); return isNaN(t) ? d : `${per === "year" ? "Year" : "Quarter"} to ${t.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })}`; };
// Names as the reader knows them: from Competitor Watch and the profile, not Yahoo's short codes ("ALS FPO [ALQ]").
function tickerName(sym, fallback) {
  const w = (profile.watch || []).find(c => c.ticker === sym);
  if (w) return W.names(w)[0];
  if (profile.company_ticker === sym) return profile.company;
  const f = String(fallback || sym).replace(/\s*\[[^\]]*\]|\bFPO\b|\bN$/g, "").replace(/\.$/, "").trim();
  // A ticker stays a ticker ("TCS.NS"); a shouted company name ("TATA STEEL") is put in title case.
  if (/^[\^A-Z0-9]+([.=-][A-Z0-9]+)?$/.test(f)) return f;
  return /^[A-Z0-9 .&'-]+$/.test(f) ? f.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : f;
}


// You and every listed rival, plus anything on the watchlist.
const mineTickers = () => [...new Set([...rivalTickerList().map(x => x[0]), ...(profile.company_ticker ? [profile.company_ticker] : []), ...profile.stock_tickers])];
function finTickers() {
  if (finSet === "bell" || !mineTickers().length) return BELLWETHERS;
  return mineTickers();
}

PAGES.earnings = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Results</div><h2>Company Financials</h2>
  <p class="lede">Latest reported results: revenue, EBITDA, margins and growth. Quarterly where the company reports quarters, otherwise its latest full year.</p></div>
  <div class="seg" role="group" aria-label="Which companies" style="margin-top:16px">
    <button data-act="finset" data-set="mine" aria-pressed="${finSet === "mine" && mineTickers().length > 0}" ${mineTickers().length ? "" : "disabled"}>You &amp; rivals</button>
    <button data-act="finset" data-set="bell" aria-pressed="${finSet === "bell" || !mineTickers().length}">Bellwethers</button></div>
  ${mineTickers().length ? "" : `<p class="meta">Add your company's and rivals' tickers in <a href="#profile" class="linkbtn">Profile</a> to compare yourselves.</p>`}
  <div class="btnrow"><button class="btn" data-act="finai">Explain these results for me</button></div>
  <div id="finBox" style="margin-top:8px">${skeleton(6)}</div>
  <p class="note">Figures from Yahoo Finance's fundamentals data, as reported in each company's latest quarter. Some companies report in a different currency from their share listing. Growth is year on year. Margins are calculated here from the reported figures.</p>${foot()}`;

let finSeq = 0;
async function fillEarnings(force) {
  const box = $("finBox"); if (!box) return;
  const syms = finTickers(), my = ++finSeq;
  try {
    // Results come 12 companies at a time.
    const parts = []; for (let i = 0; i < syms.length; i += 12) parts.push(syms.slice(i, i + 12));
    const [fs, q] = await Promise.all([Promise.all(parts.map(p => getJSON(`/api/fundamentals?s=${encodeURIComponent(p.join(","))}`).catch(() => ({ companies: p.map(symbol => ({ symbol, error: "unavailable" })) })))), fetchQuotes(syms, force).catch(() => [])]);
    const f = { companies: fs.flatMap(x => x.companies || []) };
    if (!$("finBox") || my !== finSeq) return;
    if (f.companies.length && f.companies.every(c => c.error === "unavailable")) throw new Error("all failed");
    finRows = f.companies.map(c => {
      const qq = q.find(x => x.symbol === c.symbol) || {};
      const name = tickerName(c.symbol, qq.name && !/^\^/.test(qq.name) ? qq.name : c.symbol);
      const h = c.history || [], L = h[0] || {}, cur = c.currency || qq.currency;
      // Year-ago period: the one closest to 365 days before the latest, within 45 days.
      const t0 = Date.parse(L.date), Y = h.slice(1).find(x => Math.abs((t0 - Date.parse(x.date)) / 864e5 - 365) <= 45) || null;
      const rev = L.revenue, ebitda = L.ebitda ?? (L.ebit != null ? null : null);
      const r = {
        symbol: c.symbol, name, cur, date: L.date, per: c.period || "quarter", ok: !c.error && !!L.date,
        rev, ebitda, op: L.operatingIncome ?? L.ebit, net: L.netIncome,
        growth: rev != null && Y && Y.revenue ? ((rev - Y.revenue) / Math.abs(Y.revenue)) * 100 : null,
        em: rev && ebitda != null ? (ebitda / rev) * 100 : null,
        om: rev && (L.operatingIncome ?? L.ebit) != null ? ((L.operatingIncome ?? L.ebit) / rev) * 100 : null,
        nm: rev && L.netIncome != null ? (L.netIncome / rev) * 100 : null,
        trend: [...h].reverse().map(x => x.revenue)
      };
      r.text = `${qLabel(r.date, r.per)}: revenue ${money(r.rev, cur)} (${pctTxt(r.growth)} YoY), EBITDA ${money(r.ebitda, cur)} (${pctTxt(r.em)} margin), operating margin ${pctTxt(r.om)}, net profit ${money(r.net, cur)} (${pctTxt(r.nm)} margin)`;
      return r;
    });
    renderFin();
  } catch { box.innerHTML = `<p class="empty">Results data is unavailable right now. <button class="linkbtn" data-act="refresh">Try again</button></p>`; }
}

// One table: every company on one row, so growth and margins can be compared at a glance. Bars show size of each figure.
function finSummary(rows) {
  // You against your rivals only; stocks on your personal watchlist aren't competitors.
  const rivalSyms = new Set(rivalTickerList().map(x => x[0]));
  const ok = rows.filter(r => r.ok && rivalSyms.has(r.symbol)), me = ok.find(r => r.symbol === profile.company_ticker);
  if (!me || ok.length < 3) return "";
  const rank = (k, hi = true) => { const v = ok.filter(r => r[k] != null).sort((a, b) => hi ? b[k] - a[k] : a[k] - b[k]); const i = v.indexOf(me); return i < 0 ? null : [i + 1, v.length]; };
  const line = (label, k) => { const r = rank(k); if (!r || me[k] == null) return ""; const [i, n] = r; const pos = i === 1 ? "the best" : i === n ? "the lowest" : i <= Math.ceil(n / 3) ? "near the top" : i > n - Math.ceil(n / 3) ? "near the bottom" : "mid-pack";
    return `<li><b>${esc(label)} ${pctTxt(me[k])}</b>: ${pos}, ${ordinal(i)} of ${n}.</li>`; };
  const fast = ok.filter(r => r.growth != null).sort((a, b) => b.growth - a.growth)[0], fat = ok.filter(r => r.em != null).sort((a, b) => b.em - a.em)[0];
  return `<div class="fin-sum"><h3>How ${esc(me.name)} compares</h3><ul>${line("Revenue growth", "growth")}${line("EBITDA margin", "em")}${line("Net margin", "nm")}
    ${fast && fast !== me ? `<li>Fastest grower: <b>${esc(fast.name)}</b> at ${pctTxt(fast.growth)}.</li>` : ""}${fat && fat !== me ? `<li>Richest margins: <b>${esc(fat.name)}</b>, ${pctTxt(fat.em)} EBITDA.</li>` : ""}</ul>
    <p class="meta">Periods differ: some companies report quarters, others only full years. Check the Period column before comparing.</p></div>`;
}
const ordinal = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
function renderFin() {
  const box = $("finBox"); if (!box) return;
  const key = { growth: "growth", net: "nm", ebitda: "em", size: "rev" }[finSort];
  const rows = [...finRows].sort((a, b) => (b.ok - a.ok) || ((b[key] ?? -Infinity) - (a[key] ?? -Infinity)));
  view.querySelectorAll("[data-act=finsort]").forEach(x => x.setAttribute("aria-pressed", x.dataset.sort === finSort));
  const ok = rows.filter(r => r.ok), max = k => Math.max(1, ...ok.map(r => Math.abs(r[k] ?? 0)));
  const mg = max("growth"), me_ = max("em"), mn = max("nm");
  const bar = (v, m) => v == null ? `<span class="meta">–</span>` : `<span class="fbar"><i class="${v < 0 ? "neg" : ""}" style="width:${Math.min(100, Math.abs(v) / m * 100).toFixed(1)}%"></i></span><span class="${v < 0 ? "down" : ""}">${pctTxt(v)}</span>`;
  const th = (k, l) => `<th><button data-act="finsort" data-sort="${k}" aria-pressed="${finSort === k}">${l}${finSort === k ? " ↓" : ""}</button></th>`;
  box.innerHTML = (finSet !== "bell" ? finSummary(rows) : "") + (ok.length ? `<div class="ftable-wrap"><table class="ftable">
    <thead><tr><th>Company</th><th>Period</th>${th("size", "Revenue")}${th("growth", "Growth YoY")}${th("ebitda", "EBITDA margin")}${th("net", "Net margin")}</tr></thead>
    <tbody>${ok.map(r => `<tr class="${r.symbol === profile.company_ticker ? "me" : ""}">
      <td><span class="fco">${logo(siteFor(r.name), 22)}<b>${esc(r.name)}</b></span></td>
      <td class="meta">${esc(qLabel(r.date, r.per))}</td>
      <td class="num">${money(r.rev, r.cur)}</td>
      <td>${bar(r.growth, mg)}</td><td>${bar(r.em, me_)}</td><td>${bar(r.nm, mn)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">No results data right now.</p>`)
    + (rows.filter(r => !r.ok).length ? `<p class="note">No figures from Yahoo for: ${rows.filter(r => !r.ok).map(r => `<a href="https://finance.yahoo.com/quote/${encodeURIComponent(r.symbol)}/financials" target="_blank" rel="noopener">${esc(r.name)}</a>`).join(", ")}.</p>` : "")
    + (finSet !== "bell" && privateRivals().length ? `<p class="note">Privately held, so no published figures: ${esc(privateRivals().join(", "))}.</p>` : "");
}

// ---------- rates board ----------
PAGES.rates = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Central banks</div><h2>Rates Board</h2>
  <p class="lede">Where the big central banks stand, their last move and when they meet next.</p></div>
  <div class="btnrow"><button class="btn" data-act="ratesai">What these rates mean for me</button></div>
  <div class="mk-grid" id="yieldStrip" aria-label="Bond yields and currencies"></div>
  <div id="ratesBox">${skeleton(6)}</div>${foot()}`;

let ratesData = null;
const BANK_RE = {
  rbi: /\bRBI\b|Reserve Bank of India|\bMPC\b|repo rate/i,
  fed: /\bFed\b|Federal Reserve|\bFOMC\b|Powell/,
  ecb: /\bECB\b|European Central Bank|Lagarde/,
  boe: /Bank of England|\bBoE\b|Bailey/,
  boj: /Bank of Japan|\bBOJ\b|\bBoJ\b|Ueda/,
  pboc: /loan prime rate|\bLPR\b|\bPBOC\b|\bPBoC\b|People's Bank of China/
};
async function fillRates() {
  const box = $("ratesBox"); if (!box) return;
  try {
    ratesData = ratesData || await getJSON("/data/rates.json");
    const banks = ratesData.banks;
    // A card per bank: the rate big, which way it last moved, and how long until the next decision. Upcoming decisions first.
    const today = Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    const FLAG = { rbi: "🇮🇳", fed: "🇺🇸", ecb: "🇪🇺", boe: "🇬🇧", boj: "🇯🇵", pboc: "🇨🇳" };
    const days = b => { const t = nextDate(b.next); return t == null ? null : Math.round((t - today) / 864e5); };
    const inTxt = d => d == null ? "" : d < 0 ? "" : d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`;
    const top = Math.max(...banks.map(b => parseFloat(String(b.rate).split(/[–-]/).pop()) || 0), 1);
    const soon = banks.map(b => ({ b, d: days(b) })).filter(x => x.d != null && x.d >= 0).sort((a, b) => a.d - b.d);
    const groups = []; soon.forEach(x => { const g = groups.find(g => g.k === shortDate(x.b.next)); g ? g.b.push(x.b) : groups.push({ k: shortDate(x.b.next), d: x.d, b: [x.b] }); });
    // Upcoming decisions first; ones that have just happened (awaiting the daily update) go last.
    const sortDay = b => { const d = days(b); return d == null ? 999 : d < 0 ? 1000 - d : d; };
    const order = [...banks].sort((a, b) => sortDay(a) - sortDay(b));
    box.innerHTML = (groups.length ? `<div class="rsoon"><span class="rsoon-h">Next decisions</span>${groups.map(g => `<span class="rchip${g.d <= 7 ? " hot" : ""}"><b>${esc(g.k)}</b>${esc(g.b.map(b => b.short).join(", "))}<small>${esc(inTxt(g.d))}</small></span>`).join("")}</div>` : "")
      + `<div class="rgrid">${order.map(b => { const v = parseFloat(String(b.rate).split(/[–-]/).pop()) || 0, d = days(b);
        return `<article class="rcard r-${esc(b.dir)}">
          <header><span class="rflag" aria-hidden="true">${FLAG[b.id] || ""}</span><div><b>${esc(b.short)}</b><small>${esc(b.bank)}</small></div><span class="tag ${b.dir === "up" ? "t-up" : b.dir === "down" ? "t-down" : "t-flat"}">${b.dir === "up" ? "▲ Raised" : b.dir === "down" ? "▼ Cut" : "■ On hold"}</span></header>
          <div class="rbig">${esc(b.rate)}<small>${esc(b.measure)}</small></div>
          <dl><div><dt>Last move</dt><dd>${esc(b.last)}</dd></div><div><dt>Next decision</dt><dd>${esc(b.next)}${d != null && d >= 0 ? ` <span class="${d <= 7 ? "tnew" : "meta"}">· ${esc(inTxt(d))}</span>` : d != null ? ` <span class="meta">· decided, update due</span>` : ""}</dd></div></dl>
          <p class="rstance"><span class="meta">Stance</span> ${esc(b.stance)}</p>
          <p class="latest" id="lat-${esc(b.id)}"><span class="meta">Latest headline…</span></p>
          <a class="rsrc" href="${esc(safeUrl(b.url))}" target="_blank" rel="noopener">${esc(b.source)} ↗</a>
        </article>`; }).join("")}</div>
      <p class="meta" style="margin-top:12px">Rates checked ${esc(new Date(ratesData.updated + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))} against each central bank's own release.</p>`;
    const qs = banks.map(b => `q=${encodeURIComponent(b.news)}`).join("&");
    // A bank's latest headline has to name that bank; market wraps and week-ahead previews that only mention it are skipped.
    newsJSON(`/api/news?${qs}&days=14&n=10`).then(d => banks.forEach(b => {
      const el = $(`lat-${b.id}`); if (!el) return;
      const r = (d.results || []).find(x => x.q === b.news.replace(/\s+/g, " ").trim());
      const re = BANK_RE[b.id], it = r && r.items.find(i => (!re || re.test(i.title)) && keep("topic", i.title, "", [], {}));
      el.innerHTML = it ? `<span class="kicker">Latest</span> <a href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(it.title)))}</a> <span class="meta">${esc(it.source)} · ${esc(timeAgo(it.time))}</span>` : `<span class="meta">No headline about ${esc(b.short)} in the last two weeks.</span>`;
    })).catch(() => {});
  } catch { box.innerHTML = `<p class="empty">Couldn't load the rates board.</p>`; }
  const ys = $("yieldStrip");
  fetchQuotes(["^TNX", "INR=X", "EURUSD=X", "JPY=X", "DX-Y.NYB"]).then(qs => {
    if (!ys.isConnected) return;
    const names = { "^TNX": "US 10-yr yield", "INR=X": "USD / INR", "EURUSD=X": "EUR / USD", "JPY=X": "USD / JPY", "DX-Y.NYB": "Dollar index" };
    ys.innerHTML = qs.filter(q => q.price != null).map(q => `<button class="mk" data-act="stock" data-s="${esc(q.symbol)}" data-n="${esc(names[q.symbol] || q.symbol)}"><span class="mk-n">${esc(names[q.symbol] || q.symbol)}</span><b class="mk-p">${fmt(q.price)}${q.symbol === "^TNX" ? "%" : ""}</b><span class="mk-c">${chg(q)}</span></button>`).join("");
  }).catch(() => {});
}

// ---------- world map ----------
let region = null;
const REGION_COLORS = { india: "#8a1f2b", na: "#2f4b6e", eu: "#4f6d4f", mea: "#9a6b2f", nasia: "#6b3f6e", sea: "#2f6e6b", latam: "#7a5a3a" };
function regionOfLL(lon, lat) {
  if (lon >= 60 && lon <= 92 && lat >= 5 && lat <= 37) return "india";
  if (lon < -30) return lat > 28 ? "na" : "latam";
  if ((lon >= -25 && lon <= 60 && lat > 35) || lat >= 55) return "eu";
  if (lon > 92 && lat >= 20) return "nasia";
  if (lon > 92 && lat < 20) return "sea";
  if (lon > 110) return "sea";
  return "mea";
}
const homeRegion = () => /india/i.test(profile.country) ? "india" : /united states|usa|canada/i.test(profile.country) ? "na" : /uae|saudi|qatar|africa|egypt|oman|kuwait|bahrain/i.test(profile.country) ? "mea" : "india";

PAGES.world = () => {
  region = region || homeRegion();
  return `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Geography</div><h2>World Map</h2>
  <p class="lede">Tap a region for its live news and markets, then get a briefing on what it means for ${esc(profile.company)}.</p></div>
  <div class="front-grid"><div class="front-main">
  <div class="map" id="map" aria-hidden="true"></div>
  <div class="chips" role="group" aria-label="Regions">${REGIONS.map(r => `<button class="chip region" data-act="region" data-id="${r.id}" aria-pressed="${region === r.id}" style="--rc:${REGION_COLORS[r.id]}">${esc(r.name)}</button>`).join("")}</div>
  <div id="regionBox"></div>${foot()}</div>
  <aside class="front-side" aria-label="Currencies"><div class="sc"><h3>Currencies in rupees</h3><div id="fxBox">${skeleton(6)}</div><p class="meta" id="fxT"></p></div></aside></div>`;
};

let geo = null;
async function drawMap() {
  const box = $("map"); if (!box) return;
  try {
    if (!geo) {
      const [d3, topo, world] = await Promise.all([
        import("https://cdn.jsdelivr.net/npm/d3-geo@3/+esm"), import("https://cdn.jsdelivr.net/npm/topojson-client@3/+esm"),
        fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json").then(r => r.json())]);
      const feats = topo.feature(world, world.objects.countries).features.filter(f => f.id !== "010");
      const proj = d3.geoNaturalEarth1().fitSize([800, 400], { type: "FeatureCollection", features: feats });
      const path = d3.geoPath(proj);
      geo = feats.map(f => { const [lon, lat] = d3.geoCentroid(f); return { d: path(f), r: regionOfLL(lon, lat) }; });
    }
    if (!box.isConnected) return;
    box.innerHTML = `<svg viewBox="0 0 800 400">${REGIONS.map(r => `<g class="rg${region === r.id ? " on" : ""}" data-act="region" data-id="${r.id}" style="--rc:${REGION_COLORS[r.id]}">${geo.filter(g => g.r === r.id).map(g => `<path d="${g.d}"/>`).join("")}</g>`).join("")}</svg>`;
  } catch { box.remove(); }
}

// What one unit of each major currency costs in rupees, and today's move.
const FX = [["USDINR=X", "🇺🇸", "United States", "US dollar"], ["EURINR=X", "🇪🇺", "Germany, France, euro area", "Euro"], ["GBPINR=X", "🇬🇧", "United Kingdom", "Pound"],
  ["JPYINR=X", "🇯🇵", "Japan", "Yen"], ["CNYINR=X", "🇨🇳", "China", "Yuan"], ["SGDINR=X", "🇸🇬", "Singapore", "Singapore dollar"], ["AEDINR=X", "🇦🇪", "UAE", "Dirham"],
  ["SARINR=X", "🇸🇦", "Saudi Arabia", "Riyal"], ["AUDINR=X", "🇦🇺", "Australia", "Australian dollar"], ["CHFINR=X", "🇨🇭", "Switzerland", "Swiss franc"], ["CADINR=X", "🇨🇦", "Canada", "Canadian dollar"], ["KRWINR=X", "🇰🇷", "South Korea", "Won"]];
async function fillFx(force) {
  const box = $("fxBox"); if (!box) return;
  const qs = await fetchQuotes(FX.map(x => x[0]), force).catch(() => []);
  if (!$("fxBox")) return;
  // A rupee that buys less of a currency (its price up) means that currency got stronger against the rupee.
  box.innerHTML = FX.map(([s, f, c, n]) => { const q = qs.find(x => x.symbol === s); if (!q || q.price == null) return "";
    const up = (q.pct || 0) >= 0, per100 = q.price < 1;
    return `<button class="fx" data-act="stock" data-s="${esc(s)}" data-n="${esc(n)} in rupees"><span class="fx-f" aria-hidden="true">${f}</span><span class="fx-n"><b>${esc(c)}</b><small>${per100 ? "100 " : "1 "}${esc(n)}</small></span><b class="num">₹${fmt(per100 ? q.price * 100 : q.price)}</b><em class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${fmt(Math.abs(q.pct || 0))}%</em></button>`; }).join("") || `<p class="meta">Currency prices unavailable right now.</p>`;
  const t = $("fxT"); if (t) t.textContent = "▲ means that currency got stronger against the rupee today. Tap one for its chart.";
}
async function fillRegion(force) {
  const box = $("regionBox"); if (!box) return;
  const id = region, r = REGIONS.find(x => x.id === id);
  box.innerHTML = `<div class="section-title"><h3>${esc(r.name)}</h3><button data-act="regionai">Brief me on it</button></div>
    <div class="mk-grid" id="regionMk">${r.mk.map(([, n]) => `<div class="mk"><span class="mk-n">${esc(n)}</span><b class="mk-p">–</b></div>`).join("")}</div>
    <h4 class="sub-h">Latest headlines</h4><div id="regionNews">${skeleton(5)}</div>`;
  fetchQuotes(r.mk.map(m => m[0]), force).then(qs => {
    const el = $("regionMk"); if (!el || region !== id) return;
    el.innerHTML = r.mk.map(([s, n]) => { const q = qs.find(x => x.symbol === s) || {}; return `<button class="mk" data-act="stock" data-s="${esc(s)}" data-n="${esc(n)}"><span class="mk-n">${esc(n)}</span><b class="mk-p">${q.price != null ? fmt(q.price) : "–"}</b>${q.price != null ? `<span class="mk-c">${chg(q)}</span>` : ""}</button>`; }).join("");
  }).catch(() => {});
  try {
    const res = await fetchDesk(`region-${id}`, force); deskCache[`region-${id}`] = res;
    const el = $("regionNews"); if (!el || region !== id) return;
    const items = deskItems(res).sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 10);
    el.innerHTML = items.length ? `<ul class="stories">${items.map(it => storyLi({ ...it, why: String(it.label || "").replace(/^[^:]*:\s*/, "").replace(/^\w/, c => c.toUpperCase()) })).join("")}</ul>` : `<p class="empty">No fresh headlines for this region.</p>`;
  } catch { const el = $("regionNews"); if (el) el.innerHTML = `<p class="empty">Couldn't load news for this region.</p>`; }
}

// ---------- deals ----------
let fx = null;
async function getFx() {
  if (fx) return fx;
  const qs = await fetchQuotes(["INR=X", "EURUSD=X", "GBPUSD=X"]).catch(() => []);
  const p = s => (qs.find(q => q.symbol === s) || {}).price;
  return (fx = { INR: p("INR=X") || 90, EUR: p("EURUSD=X") ? 1 / p("EURUSD=X") : 0.9, GBP: p("GBPUSD=X") ? 1 / p("GBPUSD=X") : 0.78 });
}
// One row per deal: many outlets report the same deal at the same size.
// One row per deal: the same deal reported at slightly different values ("$11.2B", "$10B in talks") counts once.
function uniqDeals(list) {
  const out = [];
  list.sort((a, b) => b.usd - a.usd || (b.time || 0) - (a.time || 0)).forEach(x => {
    const dup = out.find(o => sameStory(o.title, x.title) || (Math.abs(o.usd - x.usd) / Math.max(o.usd, x.usd) < 0.2 && [...storyWords(o.title)].filter(w => storyWords(x.title).has(w)).length >= 2));
    if (dup) { dup.more = [...(dup.more || []), { source: x.source, link: x.link, time: x.time }]; return; }
    out.push({ ...x });
  });
  return out;
}
// What kind of deal a headline describes.
const DEAL_KIND = [[/\b(talks|considering|weighs|explor\w*|plans? to|nears?|in race|bid for|offer for|eyes)\b/i, "In talks"], [/\b(ipo|listing|lists)\b/i, "IPO"],
  [/\b(raises?|raised|funding|series [a-h]|seed round|investment from)\b/i, "Funding"], [/\bmerg\w*\b/i, "Merger"], [/\b(stake|minority)\b/i, "Stake"], [/\b(acquir\w*|buy|buys|bought|takeover|to purchase)\b/i, "Acquisition"]];
const dealKind = t => (DEAL_KIND.find(([re]) => re.test(t)) || [, "Deal"])[1];
const INDIA_RE = /\b(india|indian|crore|lakh|rs\.?|₹|sebi|nse|bse|mumbai|bengaluru|bangalore|delhi|hyderabad|chennai|pune|gurugram|noida|ahmedabad|kolkata|tata|reliance|adani|infosys|wipro|mahindra)\b/i;
const usd = v => v >= 1e9 ? `$${fmt(v / 1e9, 1)}B` : v >= 1e6 ? `$${fmt(v / 1e6, 0)}M` : `$${fmt(v / 1e3, 0)}K`;

PAGES.deals = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">M&amp;A</div><h2>Deals &amp; Valuations</h2>
  <p class="lede">This week's acquisitions, mergers and funding rounds. Deal sizes are read from the headlines and shown in US dollars.</p></div>
  <div class="btnrow"><button class="btn" data-act="dealsai">What these deals mean for me</button></div>
  <div id="dealsBox">${skeleton(8)}</div>
  <p class="note">Sizes are taken from headlines and converted at today's exchange rates. A headline can quote a total deal value or a stake value; open the story to confirm.</p>${foot()}`;

let dealRows = [], dealFilter = "all";
async function fillDeals(force) {
  const box = $("dealsBox"); if (!box) return;
  try {
    const [res, f] = await Promise.all([fetchDesk("deals", force), getFx()]);
    deskCache.deals = res;
    const words = industryWords(profile), rivals = watchList().flatMap(c => W.names(c));
    dealRows = uniqDeals(deskItems(res).map(it => ({ ...it, usd: dealValue(it.title, f) })).filter(x => x.usd)).map(x => {
      const t = W.cleanTitle(x.title), rival = rivals.find(n => new RegExp(`(^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`, "i").test(t));
      return { ...x, kind: dealKind(t), india: INDIA_RE.test(t), mine: rival ? `Rival: ${rival}` : fieldHit(t, words) ? "Your field" : "" };
    });
    renderDeals(res);
  } catch { box.innerHTML = `<p class="empty">Couldn't load deals right now.</p>`; }
}
// A deal tracker like the ones on deal desks: the week in numbers, filters, then one line per deal.
function renderDeals(res) {
  const box = $("dealsBox"); if (!box) return;
  res = res || deskCache.deals;
  const pick = { all: () => true, india: d => d.india, global: d => !d.india, mine: d => !!d.mine, funding: d => d.kind === "Funding" || d.kind === "IPO", ma: d => ["Acquisition", "Merger", "Stake"].includes(d.kind) }[dealFilter] || (() => true);
  const rows = dealRows.filter(pick), total = arr => arr.reduce((s, d) => s + (d.kind === "In talks" ? 0 : d.usd), 0);
  const india = dealRows.filter(d => d.india), mine = dealRows.filter(d => d.mine), top = dealRows[0];
  const money = v => v > 0 ? usd(v) : "–";
  const stat = (k, v, sub) => `<div class="dstat"><span class="kicker">${k}</span><b>${v}</b><small>${sub}</small></div>`;
  const chip = (id, l, n) => `<button data-act="dealf" data-f="${id}" aria-pressed="${dealFilter === id}">${l}${n != null ? ` <small>${n}</small>` : ""}</button>`;
  box.innerHTML = (dealRows.length ? `<div class="dstats">
      ${stat("This week", money(total(dealRows)), `${dealRows.length} deals with a disclosed value`)}
      ${stat("Biggest", top ? usd(top.usd) : "–", top ? esc(W.cleanTitle(top.title).slice(0, 70)) + (W.cleanTitle(top.title).length > 70 ? "…" : "") : "")}
      ${stat("In India", money(total(india)), `${india.length} deals`)}
      ${stat("Your field", String(mine.length), mine.length ? "deals involving your rivals or industry" : "none this week")}
    </div>
    <div class="seg dseg" role="group" aria-label="Show">${chip("all", "All", dealRows.length)}${chip("mine", "Your field", mine.length)}${chip("india", "India", india.length)}${chip("global", "Global", dealRows.length - india.length)}${chip("ma", "M&amp;A")}${chip("funding", "Funding &amp; IPOs")}</div>
    ${rows.length ? `<ol class="dlist">${rows.slice(0, 20).map(d => { const i = reg(d); return `<li class="${d.mine ? "dmine" : ""}">
      <div class="dval"><b>${usd(d.usd)}</b><span class="dk dk-${esc(d.kind.toLowerCase().replace(/\W/g, ""))}">${esc(d.kind)}</span></div>
      <div class="dbody"><a href="${esc(safeUrl(d.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(d.title)))}</a>
        <div class="dmeta">${d.mine ? `<span class="tag t-mine">${esc(d.mine)}</span>` : ""}<span class="tag">${d.india ? "India" : "Global"}</span><span class="meta">${esc(d.source)} · <span class="${Date.now() - (d.time || 0) < 36e5 ? "tnew" : ""}">${esc(timeAgo(d.time))}</span>${(d.more || []).length ? ` · also ${d.more.length} more report${d.more.length > 1 ? "s" : ""}` : ""}</span></div></div>
      <button class="why" data-act="story" data-i="${i}">${team ? "For us" : "For me"} →</button></li>`; }).join("")}</ol>` : `<p class="empty">No deals in this filter this week.</p>`}` : "")
    + res.groups.filter(g => g.items.length).map(g => `<div class="section-title"><h3>${esc(g.label)}</h3></div><ul class="stories">${g.items.slice(0, 8).map((it, k) => storyLi(it, false, k >= 3, isWide() && k === 0)).join("")}</ul>${Math.min(g.items.length, 8) > 3 ? `<button class="linkbtn" data-act="more">Show ${Math.min(g.items.length, 8) - 3} more</button>` : ""}`).join("");
}

// ---------- expansions & GCCs ----------
PAGES.expansion = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Expansion</div><h2>Expansions &amp; GCCs</h2>
  <p class="lede">Global capability centres, new offices, plants and data centres opening in India and Indian firms going abroad.</p></div>
  <div class="btnrow"><button class="btn" data-act="expai">Where should we expand next?</button></div>
  <div id="expBox">${skeleton(8)}</div>${foot()}`;

async function fillExpansion(force) {
  const box = $("expBox"); if (!box) return;
  try {
    deskCache.expansion = await fetchDesk("expansion", force);
    expCity = "";
    renderExpansion();
  } catch { box.innerHTML = `<p class="empty">Couldn't load expansions right now.</p>`; }
}
// "Where the action is": one tile per city with its number of stories. Tapping a city shows only its stories.
let expCity = "";
function renderExpansion() {
  const box = $("expBox"), res = deskCache.expansion; if (!box || !res) return;
  const counts = {};
  deskItems(res).forEach(it => { const c = cityOf(it.title); if (c) counts[c] = (counts[c] || 0) + 1; });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
  const pick = it => !expCity || cityOf(it.title) === expCity;
  const groups = res.groups.map(g => ({ ...g, items: g.items.filter(pick) })).filter(g => g.items.length);
  const wide = isWide();
  box.innerHTML = (top.length ? `<div class="section-title"><h3>Where the action is</h3><span class="meta">stories in the last 14 days${expCity ? ` · <button class="linkbtn" data-act="cityf" data-c="">Show all cities</button>` : ""}</span></div>
      <div class="city-tiles">${top.map(([c, n], i) => `<button class="ct${i === 0 ? " ct-top" : ""}" data-act="cityf" data-c="${esc(c)}" aria-pressed="${expCity === c}"><b>${n}</b><span>${esc(c)}</span></button>`).join("")}</div>` : "") +
    groups.map(g => `<div class="section-title"><h3>${esc(g.label)}</h3></div><ul class="stories">${g.items.slice(0, 8).map((it, k) => storyLi(it, false, k >= 3, wide && k === 0)).join("")}</ul>${Math.min(g.items.length, 8) > 3 ? `<button class="linkbtn" data-act="more">Show ${Math.min(g.items.length, 8) - 3} more</button>` : ""}`).join("");
}

// ---------- strategy lab ----------
const LABK = "dossier.lab.v1";
let labB = { ...LAB.BASE, ...load(LABK, {}) }, labS = { ...LAB.PRESETS[0].s }, labName = LAB.PRESETS[0].name;
const cr = v => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${fmt(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)} Cr`;

PAGES.lab = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Scenarios</div><h2>Strategy Lab</h2>
  <p class="lede">Enter your business in rough numbers, pick a shock, and see what happens to your margin. Every assumption is yours to change.</p></div>
  <div class="strip" id="labLive" aria-label="Live baseline"></div>
  <div class="section-title"><h3>Shock</h3></div>
  <div class="chips">${LAB.PRESETS.map(p => `<button class="chip" data-act="preset" data-id="${p.id}" aria-pressed="${labName === p.name}">${esc(p.name)}</button>`).join("")}</div>
  <form id="labForm" class="lab-grid" novalidate>
    ${[["fx", "Rupee weakens by (%)"], ["oil", "Oil price change (%)"], ["bp", "Interest rate change (bp)"], ["demand", "Demand change (%)"], ["wage", "Extra wage rise (%)"]].map(([k, l]) =>
      `<label class="f">${l}<input class="in" type="number" step="any" name="s_${k}" value="${labS[k]}"></label>`).join("")}
  </form>
  <div id="labOut"></div>
  <details class="peek"><summary>Your business (saved on this device)</summary>
  <form id="labBase" class="lab-grid" novalidate>
    ${[["revenue", "Annual revenue (₹ crore)"], ["margin", "EBITDA margin (%)"], ["usdShare", "Revenue in foreign currency (%)"], ["people", "Salaries, share of costs (%)"], ["imported", "Imported costs, share of costs (%)"], ["energy", "Energy & freight, share of costs (%)"], ["variable", "Costs that scale with volume (%)"], ["debt", "Borrowings (₹ crore)"], ["floating", "Floating-rate borrowings (%)"]].map(([k, l]) =>
      `<label class="f">${l}<input class="in" type="number" step="any" name="b_${k}" value="${labB[k]}"></label>`).join("")}
  </form></details>
  <div class="btnrow"><button class="btn" data-act="labai">Stress-test this with my AI</button></div>
  <p class="note">A simple sensitivity model: it moves revenue and each cost line by the shock and holds everything else equal. Use it to size a risk, not as a forecast.</p>${foot()}`;

function renderLab() {
  const out = $("labOut"); if (!out) return;
  const r = LAB.run(labB, labS), max = Math.max(...r.lines.map(l => Math.abs(l[1])), 0.01);
  out.innerHTML = `<div class="lab-res">
    <div><dt>EBITDA</dt><dd class="num">${cr(r.ebitdaNew - r.ebitda)}</dd><dd class="meta">₹${fmt(r.ebitda, 0)} → ₹${fmt(r.ebitdaNew, 0)} Cr</dd></div>
    <div><dt>Margin</dt><dd class="num ${r.marginNew < r.margin ? "down" : "up"}">${fmt(r.marginNew, 1)}%</dd><dd class="meta">from ${fmt(r.margin, 1)}% (${r.marginNew >= r.margin ? "+" : "−"}${fmt(Math.abs(r.marginNew - r.margin), 1)} pts)</dd></div>
    <div><dt>Profit after interest</dt><dd class="num ${r.profitChange < 0 ? "down" : "up"}">${cr(r.profitChange)}</dd><dd class="meta">a year</dd></div></div>
    <ol class="hbars wf">${r.lines.map(([n, v]) => `<li><div class="hb-b"><span class="hb-l">${esc(n)}</span><i class="${v < 0 ? "neg" : "pos"}" style="width:${(Math.abs(v) / max) * 55}%"></i><b class="${v < 0 ? "down" : v > 0 ? "up" : "meta"}">${cr(v)}</b></div></li>`).join("")}</ol>`;
}
async function fillLab() {
  renderLab();
  const el = $("labLive");
  fetchQuotes(["INR=X", "BZ=F", "^NSEI"]).then(qs => {
    if (!el || !el.isConnected) return;
    const n = { "INR=X": "USD / INR today", "BZ=F": "Brent today", "^NSEI": "Nifty today" };
    el.innerHTML = qs.filter(q => q.price != null).map(q => `<div class="tick"><b>${n[q.symbol]}</b><span>${fmt(q.price)}</span> ${chg(q)}</div>`).join("") + `<div class="tick"><b>RBI repo</b><span>${esc((ratesData && ratesData.banks[0].rate) || "6.00%")}</span></div>`;
  }).catch(() => {});
}

// ---------- cost map ----------
let costData = null;
const CK = "dossier.cost.v1";
let costIn = { team: 100, usCost: 150000, ...load(CK, {}) };
PAGES.costs = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Delivery</div><h2>Cost Map</h2>
  <p class="lede">What a team costs across countries, and how Indian cities compare on rent, pay rises and leasing.</p></div>
  <div class="btnrow"><button class="btn" data-act="costai">Where should we build our team?</button></div>
  <div id="costBox">${skeleton(8)}</div>${foot()}`;

async function fillCosts() {
  const box = $("costBox"); if (!box) return;
  try {
    costData = costData || await getJSON("/data/costs.json");
    const c = costData, ti = c.teamIndex;
    const teamCost = v => (costIn.team * costIn.usCost * v) / 100;
    box.innerHTML = `<p class="meta" style="margin-top:12px">Figures checked ${esc(new Date(c.updated + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))}. ${esc(c.note)}</p>
    <div class="section-title"><h3>Team cost by country</h3></div>
    <form id="costForm" class="lab-grid" novalidate>
      <label class="f">Team size<input class="in" type="number" name="team" value="${costIn.team}" min="1"></label>
      <label class="f">US cost per engineer, fully loaded ($ a year)<input class="in" type="number" name="usCost" value="${costIn.usCost}" min="0"></label></form>
    <ol class="hbars wf">${ti.rows.map(r => `<li><div class="hb-b"><span class="hb-l">${esc(r.c)}</span><i style="width:${r.v * 0.55}%"></i><b>${usd(teamCost(r.v))}</b><span class="meta">${r.v}</span></div><div class="meta" style="margin-left:120px">${esc(r.note)}</div></li>`).join("")}</ol>
    <p class="src">${esc(ti.label)}. <a href="${esc(safeUrl(ti.url))}" target="_blank" rel="noopener">${esc(ti.source)}</a>. The US cost per engineer is your assumption.</p>
    <div class="section-title"><h3>Indian cities</h3></div>
    ${c.cities.map(x => `<div class="rate"><div class="rate-h"><b>${esc(x.c)}</b><div class="rate-v">${x.rent ? esc(x.rent) : "–"}<small>${x.rent ? esc(x.rentNote || "prime rent") : "rent not reported"}</small></div></div>
      <dl class="rate-g"><div><dt>Share of leasing</dt><dd>${x.lease != null ? x.lease + "%" : "–"}</dd></div><div><dt>FY27 pay rise</dt><dd>${x.payRise != null ? x.payRise + "%" : "–"}</dd></div><div><dt>Note</dt><dd>${esc(x.note)}</dd></div></dl>
      <p class="src"><a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.source)}</a></p></div>`).join("")}
    <div class="section-title"><h3>${esc(c.payRises.label)}</h3></div>
    <ol class="hbars wf">${c.payRises.rows.map(([n, v]) => `<li><div class="hb-b"><span class="hb-l">${esc(n)}</span><i style="width:${v * 5}%"></i><b>${v}%</b></div></li>`).join("")}</ol>
    <p class="src"><a href="${esc(safeUrl(c.payRises.url))}" target="_blank" rel="noopener">${esc(c.payRises.source)}</a></p>
    <div class="section-title"><h3>Worth knowing</h3></div>
    <ul class="stories">${c.facts.map(f => `<li class="story"><h4>${esc(f.t)}</h4><p class="src"><a href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener">${esc(f.source)}</a></p></li>`).join("")}</ul>`;
  } catch { box.innerHTML = `<p class="empty">Couldn't load the cost map.</p>`; }
}

// ---------- reports ----------
const REPORTS = {
  board: { name: "Board Report", who: "the board", blurb: "The week in one page: what moved, markets, rates, deals and your next moves." },
  cfo: { name: "Finance Report", who: "the finance team", blurb: "Rates, currency, markets and the economy." },
  expansion: { name: "Expansion Report", who: "the expansion committee", blurb: "Where companies are opening offices, plants and GCCs." },
  mna: { name: "M&A Report", who: "the corporate development team", blurb: "The biggest deals, leadership moves and what they signal." },
  talent: { name: "Talent Report", who: "the CHRO", blurb: "Layoffs, hiring, visas, pay rises and where talent is cheaper." }
};
let reportId = "board", reportText = "";

PAGES.reports = () => `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Reports</div><h2>${esc(REPORTS[reportId].name)}</h2>
  <p class="lede">${esc(REPORTS[reportId].blurb)} Built from today's live data for ${esc(profile.company)}.</p></div>
  <div class="chips">${Object.entries(REPORTS).map(([k, r]) => `<button class="chip" data-act="report" data-id="${k}" aria-pressed="${reportId === k}">${esc(r.name.replace(" Report", ""))}</button>`).join("")}</div>
  <div class="btnrow"><button class="btn" data-act="reportai">Write this up for ${esc(REPORTS[reportId].who)}</button><button class="btn ghost small" data-act="reportcopy">Copy as text</button></div>
  <article class="report" id="reportBox">${skeleton(10)}</article>${foot()}`;

// Markets in a report: biggest movers first, each a tile with its price, change and month's trend, and one line saying what happened.
const pctS = v => `${v >= 0 ? "up" : "down"} ${fmt(Math.abs(v))}%`;
function marketSummary(rows) {
  if (!rows.length) return "";
  const top = rows[0], ind = rows.filter(r => r.s === "^NSEI" || r.s === "^BSESN");
  const lead = Math.abs(top.q.pct || 0) < 0.5 ? `A quiet day: nothing moved more than ${fmt(Math.abs(top.q.pct || 0))}%.` : `${top.n} had the biggest move, ${pctS(top.q.pct || 0)}.`;
  const avg = ind.length ? ind.reduce((t, r) => t + (r.q.pct || 0), 0) / ind.length : null;
  const home = avg == null || ind.includes(top) && ind.length < 2 ? "" : ` Indian shares were ${Math.abs(avg) < 0.3 ? "flat" : avg > 0 ? "higher" : "lower"} (${ind.map(r => `${r.n} ${r.q.pct >= 0 ? "+" : "−"}${fmt(Math.abs(r.q.pct || 0))}%`).join(", ")}).`;
  return lead + home;
}
function marketTiles(mk) {
  const rows = MARKETS.map(([s, n]) => ({ s, n, q: mk.find(x => x.symbol === s) })).filter(r => r.q && r.q.price != null)
    .sort((a, b) => Math.abs(b.q.pct || 0) - Math.abs(a.q.pct || 0));
  if (!rows.length) return `<div class="section-title"><h3>Markets today</h3></div><p class="empty">Prices unavailable right now.</p>`;
  return `<div class="section-title"><h3>Markets today</h3><span class="meta">biggest moves first</span></div>
    <p class="mk-sum">${esc(marketSummary(rows))}</p>
    <div class="mt-grid">${rows.map(({ s, n, q }) => { const up = (q.pct || 0) >= 0;
      return `<button class="mt" data-act="stock" data-s="${esc(s)}" data-n="${esc(n)}"><span class="mt-n">${esc(n)}</span><b>${fmt(q.price)}</b><em class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${fmt(Math.abs(q.pct || 0))}%</em>${spark(q.spark, up)}</button>`; }).join("")}</div>`;
}
const mini = (title, rows, max) => `<div class="section-title"><h3>${esc(title)}</h3></div><ol class="hbars wf">${rows.map(([n, v, label]) => `<li><div class="hb-b"><span class="hb-l">${esc(n)}</span><i class="${v < 0 ? "neg" : ""}" style="width:${Math.min(Math.abs(v) / (max || 1), 1) * 55}%"></i><b>${esc(label)}</b></div></li>`).join("")}</ol>`;
const headList = (title, items, n = 5) => !items.length ? "" : `<div class="section-title"><h3>${esc(title)}</h3></div>${items.length ? `<ul class="stories">${items.slice(0, n).map(it => storyLi(it, !!it.deskName)).join("")}</ul>` : `<p class="empty">Nothing new.</p>`}`;

async function fillReport() {
  const box = $("reportBox"); if (!box) return;
  reportText = "";
  const id = reportId, text = [`${REPORTS[id].name}, ${profile.company}, ${P.today()}`];
  const add = (h, lines) => { text.push("", h.toUpperCase(), ...lines); };
  let html = "";
  try {
    const mk = await fetchQuotes(MARKETS.map(m => m[0])).catch(() => []);
    const mkRows = MARKETS.map(([s, n]) => { const q = mk.find(x => x.symbol === s) || {}; return [n, q.pct || 0, q.price != null ? `${fmt(q.price)} (${q.pct >= 0 ? "+" : ""}${fmt(q.pct || 0)}%)` : "–"]; });
    const markets = () => { add("Markets", mkRows.map(r => `- ${r[0]}: ${r[2]}`)); return marketTiles(mk); };
    const rates = async () => { ratesData = ratesData || await getJSON("/data/rates.json"); add("Central banks", ratesData.banks.map(b => `- ${b.short} ${b.rate}: ${b.last}; next ${b.next}`));
      return `<div class="section-title"><h3>Central banks</h3></div><dl class="kv">${ratesData.banks.map(b => `<div><dt>${esc(b.short)}</dt><dd class="num">${esc(b.rate)}</dd><dd class="meta">${esc(b.last)} · next ${esc(b.next)}</dd></div>`).join("")}</dl>`; };
    // A report section: most relevant sections of the desk first, one event per row, at most one story per company.
    await loadLeaders();
    const used = [];
    const desk = async (d, title, n) => {
      const r = await fetchDesk(d).catch(() => ({ groups: [] })); deskCache[d] = r;
      const lists = r.groups.map(g => [...g.items].sort((a, b) => (b.time || 0) - (a.time || 0))), cos = new Set(), it = [];
      for (const l of lists) for (const x of l) {
        if (it.length >= n) break;
        const co = coName(x.title); if (co && cos.has(co)) continue;
        const c = clusterItems([x], used); if (!c.length) continue;
        used.push(c[0]); it.push(c[0]); if (co) cos.add(co);
      }
      add(title, it.map(i => `- ${i.title} (${i.source})`)); return headList(title, it, n);
    };
    if (id === "board") {
      const front = frontCache.length ? frontCache : await frontSections().then(x => x.flatMap(y => y.items)).catch(() => []); frontCache = front;
      used.push(...front.slice(0, 8));
      add("What moved", front.slice(0, 8).map(i => `- ${i.title} (${i.source})`));
      html = headList("What moved", front, 8) + markets() + await rates() + await desk("people", "Leadership moves", 5);
    } else if (id === "cfo") {
      html = await rates() + markets() + await desk("economy", "Economy & policy", 5);
    } else if (id === "expansion") {
      html = await desk("expansion", "Expansions & GCCs", 8);
    } else if (id === "mna") {
      const [res, f] = await Promise.all([fetchDesk("deals"), getFx()]); deskCache.deals = res;
      const sized = uniqDeals(deskItems(res).map(it => ({ ...it, usd: dealValue(it.title, f) })).filter(x => x.usd)).slice(0, 8);
      add("Biggest deals", sized.map(x => `- ${usd(x.usd)}: ${x.title} (${x.source})`));
      html = (sized.length ? mini("Biggest deals this week", sized.map(x => [x.title.slice(0, 38) + "…", x.usd, usd(x.usd)]), sized[0].usd) : "") + await desk("industry", "Deals & funding in your industry", 6);
    } else if (id === "talent") {
      costData = costData || await getJSON("/data/costs.json");
      add("Pay rises 2027", costData.payRises.rows.map(([n, v]) => `- ${n}: ${v}%`));
      html = await desk("talent", "Talent news", 10) + mini("2027 pay rises (%)", costData.payRises.rows.map(([n, v]) => [n, v, v + "%"]), 12);
    }
    if (reportId !== id || !$("reportBox")) return;
    reportText = text.join("\n");
    box.innerHTML = `<p class="meta">Prepared ${esc(P.today())} for ${esc(profile.name || profile.role || "you")}, ${esc(profile.company)}.</p>` + html;
  } catch { box.innerHTML = `<p class="empty">Couldn't build this report right now. <button class="linkbtn" data-act="refresh">Try again</button></p>`; }
}

PAGES.prep = () => `
  <div class="page-head"><div class="kicker">Meeting Prep</div><h2>Walk in knowing more</h2>
  <p class="lede">Name a company or person. Your AI builds a one-page brief: recent news, their priorities, talking points and sharp questions.</p></div>
  <form id="prepForm" novalidate>
    <label class="f" for="who">Who are you meeting?</label>
    <input class="in" id="who" placeholder="e.g. Ashok Leyland, or the CFO of Zoho" autocomplete="off" required>
    <label class="f" for="purpose">What is the meeting about?</label>
    <select class="in" id="purpose">${P.PURPOSES.map(x => `<option>${esc(x)}</option>`).join("")}</select>
    <label class="f" for="notes">Anything I should know? <span class="meta">(optional)</span></label>
    <textarea class="in" id="notes" placeholder="e.g. They are evaluating three vendors. We want a pilot in Q1."></textarea>
    <div class="err" id="prepErr" role="alert"></div>
    <button class="btn block" style="margin-top:16px" type="submit">Prepare my brief</button>
  </form>${foot()}`;

PAGES.ask = () => `
  <div class="page-head"><div class="kicker">Ask</div><h2>Ask anything</h2>
  <p class="lede">Your question goes to your AI with your profile and today's headlines attached, so the answer is about you.</p></div>
  <form id="askForm" novalidate>
    <label class="f" for="q">Your question</label>
    <textarea class="in" id="q" placeholder="e.g. Should we hold off on hiring in Q1 given the rate outlook?"></textarea>
    <div class="err" id="askErr" role="alert"></div>
    <button class="btn block" style="margin-top:12px" type="submit">Ask my AI</button>
  </form>
  <div class="section-title"><h3>Try one of these</h3></div>
  <div class="chips">${P.suggestions(profile).map(s => `<button class="chip" data-act="chip">${esc(s)}</button>`).join("")}</div>${foot()}`;

PAGES.week = () => `
  <div class="page-head"><div class="kicker">Week Ahead</div><h2>The next seven days</h2>
  <p class="lede">Central bank meetings, data releases, results from ${esc(profile.company)} and your rivals, policy deadlines and events in ${esc(profile.city)}. Your AI checks each date on official sources.</p></div>
  <button class="btn block" style="margin-top:18px" data-act="week">Build my week ahead</button>${foot()}`;

PAGES.group = () => `
  <div class="page-head"><div class="kicker">Group Brief</div><h2>For the WhatsApp group</h2>
  <p class="lede">A short, general brief for a group of business leaders: India, the world, markets and one tech story. Formatted for WhatsApp, under 1,300 characters.</p></div>
  <ol class="steps" style="margin-top:20px">
    <li><h4>Write it</h4><p>Your AI searches today's news and writes the message.</p><button class="btn" data-act="group">Write today's group brief</button></li>
    <li><h4>Check it</h4><p>Read it once. Fix anything that looks off before it goes out under your name.</p></li>
    <li><h4>Forward it</h4><p>Copy the reply and paste it into the group.</p></li>
  </ol>${foot()}`;

let joinCode = "", copyData = null;
PAGES.join = () => `<div class="joinbox" id="joinBox">${skeleton(4)}</div>`;
async function fillJoin() {
  const box = $("joinBox"); if (!box) return;
  try {
    if (team && team.invite === joinCode) { box.innerHTML = `<div class="kicker">Invite</div><h2>You're already in ${esc(team.name)}</h2><p class="lede">This is your team's own invite link.</p><a class="btn" href="#front">Go to your Dossier</a>`; document.title = `Dossier · ${team.name}`; return; }
    const i = await teamApi("info", { code: joinCode });
    if (!$("joinBox")) return;
    document.title = `Dossier · Join ${i.name}`;
    box.innerHTML = `<div class="kicker">You're invited</div><h2>Join ${esc(i.name)}</h2>
      <p class="lede">${esc(i.by)} uses Dossier for ${esc(i.company || "the business")} and invited you to see the same thing: the same rivals, news, profiles and briefs. ${i.count > 1 ? `${i.count} people are in this team.` : ""}</p>
      <label class="f" for="joinName">Your name</label><input class="in" id="joinName" value="${esc((profile && profile.name) || "")}" autocomplete="name" placeholder="e.g. Priya Sharma">
      ${team ? `<p class="note">You're in <b>${esc(team.name)}</b> now. Joining this team takes you out of that one.</p>` : profile ? `<p class="note">Your own setup is kept on this phone. Leave the team any time to go back to it.</p>` : ""}
      <div class="btnrow" style="margin-top:14px"><button class="btn" data-act="joingo">Join ${esc(i.name)}</button></div>
      <div class="err" id="joinErr" role="alert"></div>`;
  } catch (e) {
    if (!$("joinBox")) return;
    box.innerHTML = `<div class="kicker">Invite</div><h2>This link doesn't work</h2><p class="lede">${esc(e.off ? "Team sharing isn't switched on yet. Ask the person who sent it." : /fetch/i.test(e.message) ? "No connection. Check your internet and open the link again." : e.message)}</p><a class="btn" href="#${profile ? "front" : "setup"}">${profile ? "Back to your Dossier" : "Set up your own Dossier"}</a>`;
  }
}
PAGES.copy = () => {
  if (!copyData) return `<div class="joinbox"><h2>This link doesn't work</h2><p class="lede">It may have been cut short when it was sent. Ask for it again.</p></div>`;
  return `<div class="joinbox"><div class="kicker">Shared setup</div><h2>Use this Dossier setup</h2>
    <p class="lede">Someone shared their Dossier setup for ${esc(copyData.company || "their business")}: ${esc(String((copyData.watch || []).length))} rivals, ${esc(copyData.industry || "")}, ${esc(copyData.city || "")}. You'll see the same news and profiles.</p>
    <label class="f" for="copyName">Your name</label><input class="in" id="copyName" value="${esc((profile && profile.name) || "")}" autocomplete="name">
    ${profile ? `<p class="note">This replaces your current setup on this phone.</p>` : ""}
    <div class="btnrow" style="margin-top:14px"><button class="btn" data-act="copyuse">Use this setup</button></div><div class="err" id="copyErr" role="alert"></div></div>`;
};
// The Team card on the profile page.
function teamCard() {
  if (team) {
    const link = `${location.origin}/#join=${team.invite}`, n = (team.members || []).length;
    return `<section class="teamcard"><div class="tc-h"><div><div class="kicker">Your team</div><h3>${esc(team.name)}</h3><p class="meta">${n === 1 ? "Only you so far. Send the link below to bring people in." : `${n} people see this same Dossier.`} Anyone in the team can change the setup.</p></div></div>
      <label class="f">Invite link</label><div class="tc-link"><input class="in" readonly value="${esc(link)}" id="teamLink"><button class="btn small" data-act="teamcopy">Copy</button><a class="btn small ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Join ${team.name} on Dossier: ${link}`)}">WhatsApp</a></div>
      <p class="meta">Anyone with this link can join, so send it only to people who should see this. <button class="linkbtn" data-act="teamnew">Make a new link</button> (the old one stops working).</p>
      <ul class="tc-mem">${(team.members || []).map(m => `<li><span class="logo-ph">${esc((m.name || "?")[0])}</span><div><b>${esc(m.name)}${m.me ? " (you)" : ""}</b><small>${m.creator ? "Started the team · " : ""}joined ${esc(new Date(m.joined).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))}</small></div>${m.me ? "" : `<button class="x" data-act="teamrm" data-id="${esc(m.id)}" data-n="${esc(m.name)}" aria-label="Remove ${esc(m.name)}">×</button>`}</li>`).join("")}</ul>
      <div class="btnrow"><button class="btn small ghost" data-act="teamleave">Leave team</button></div></section>`;
  }
  return `<section class="teamcard" id="teamCard"><div class="kicker">Your team</div><h3>Share this Dossier with your team</h3>
    <p class="meta">Invite people with a link. Everyone who joins sees exactly what you see: the same rivals, news, profiles and briefs, and anyone can update the setup for everyone.</p>
    <div id="teamGo">${skeleton(1)}</div></section>`;
}
async function fillTeamCard() {
  const box = $("teamGo"); if (!box) return;
  const on = await teamEnabled();
  if (!$("teamGo")) return;
  box.innerHTML = on ? `<div class="tc-new"><div><label class="f" for="teamName">Team name</label><input class="in" id="teamName" value="${esc(`${profile.company}${profile.city ? ` ${profile.city}` : ""}`)}"></div>
      <div><label class="f" for="teamMe">Your name</label><input class="in" id="teamMe" value="${esc(profile.name || "")}"></div></div>
      <div class="btnrow"><button class="btn" data-act="teamcreate">Create team and get invite link</button></div><div class="err" id="teamErr" role="alert"></div>`
    : `<p class="note">Live team sharing switches on once its storage is connected. Until then, this link copies your setup onto someone else's phone (later changes won't follow).</p>
      <div class="btnrow"><button class="btn small" data-act="copysetup">Copy setup link</button><a class="btn small ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`My Dossier setup: ${copyLink()}`)}">WhatsApp</a></div>`;
}

PAGES.profile = () => `
  <div class="page-head"><div class="kicker">Profile</div><h2>${esc(profile.name)}${profile.sample ? `<span class="sample-flag">Sample</span>` : ""}</h2>
  <p class="lede">${esc(profile.role)}, ${esc(profile.company)} · ${esc(profile.city)}</p></div>
  ${teamCard()}
  <div class="section-title"><h3>Your AI app</h3></div>
  <div class="pick" role="group" aria-label="AI app" style="margin-top:12px">${PROVIDERS.map(p => `<button data-act="pickprov" data-id="${p.id}" aria-pressed="${prefs.provider === p.id}">${esc(p.name)}</button>`).join("")}</div>
  <div class="section-title"><h3>Appearance</h3></div>
  <div class="seg" role="group" aria-label="Theme" style="margin-top:12px">${[["auto", "Match phone"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => `<button data-act="theme" data-t="${k}" aria-pressed="${(prefs.theme || "auto") === k}">${l}</button>`).join("")}</div>
  <div class="section-title"><h3>Presenting</h3></div>
  <label class="toggle"><input type="checkbox" data-act="mask" ${prefs.mask ? "checked" : ""}> <span>Hide figures on screen (blurs numbers until you turn it off)</span></label>
  <div class="section-title"><h3>Default brief length</h3></div><div style="margin-top:12px">${lenSeg()}</div>
  <div class="section-title"><h3>What Dossier has learned</h3>${Object.keys(learnSig.s).length ? `<button data-act="learnreset">Forget</button>` : ""}</div>
  ${learnedHtml()}
  <div class="section-title"><h3>What Dossier knows</h3></div>
  ${editForm()}
  <div class="section-title"><h3>Your activity on this device</h3><button data-act="clearlog">Clear</button></div>
  <ol class="log">${load(LOGK, []).slice(0, 25).map(([t, w]) => `<li><span class="meta">${esc(new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span> ${esc(w)}</li>`).join("") || `<li class="meta">Nothing yet.</li>`}</ol>
  <div class="section-title"><h3>Start again</h3></div>
  <div class="btnrow" style="margin-top:12px"><a class="btn ghost" href="#setup">Redo from LinkedIn</a><button class="btn ghost" data-act="clear">Clear my data</button></div>
  ${install()}${foot()}`;

// Tag boxes: type one thing, press Enter, it becomes a chip. Tickers get a company search.
const TAG_HINT = { sector_keywords: "e.g. pharmaceutical testing", clients_or_partners: "e.g. Sun Pharma", people: "e.g. Rickard Olofsson (ALS)",
  regions: "e.g. Asia Pacific", name_clashes: "e.g. motor neurone disease", stock_tickers: "Search a company, e.g. Infosys", focus: "e.g. USFDA inspections" };
const TAG_SEARCH = { stock_tickers: "tick" };
const wchipsHtml = list => (list || []).map(c => `<span class="wchip">${c.site ? logo(c.site, 16) : ""}${esc(W.names(c)[0])}</span>`).join("") || `<span class="meta">None yet</span>`;
function tagboxHtml(k, items) {
  return `<div class="tagbox"${TAG_SEARCH[k] ? ` data-search="${TAG_SEARCH[k]}"` : ""}>
    <ul class="tags" aria-live="polite">${items.map(tagChip).join("")}</ul>
    <input class="in tag-in" id="f_${k}" placeholder="${esc(TAG_HINT[k] || "Type and press Enter")}" autocomplete="off" enterkeyhint="done">
    ${TAG_SEARCH[k] ? `<ul class="cpick-r tag-r" role="listbox"></ul>` : ""}
    <input type="hidden" name="${k}" value="${esc(items.join("\n"))}"></div>`;
}
const tagChip = t => `<li class="tag"><span>${esc(t)}</span><button type="button" class="tag-x" aria-label="Remove ${esc(t)}">×</button></li>`;
function tagSync(box) { box.querySelector("input[type=hidden]").value = [...box.querySelectorAll(".tag span")].map(x => x.textContent).join("\n"); }
function tagAdd(box, raw) {
  // A pasted list still works: split on commas outside brackets, semicolons and new lines.
  const parts = String(raw || "").split(/[;\n]|,(?![^()]*\))/).map(x => x.trim().replace(/\s+/g, " ")).filter(Boolean);
  if (!parts.length) return;
  const have = new Set([...box.querySelectorAll(".tag span")].map(x => x.textContent.toLowerCase()));
  const ul = box.querySelector(".tags");
  for (let t of parts) {
    t = t.slice(0, 80); if (box.dataset.search === "tick") t = t.toUpperCase();
    if (have.has(t.toLowerCase()) || ul.children.length >= 24) continue;
    have.add(t.toLowerCase()); ul.insertAdjacentHTML("beforeend", tagChip(t));
  }
  tagSync(box);
}
function tagCommit(inp) { const box = inp.closest(".tagbox"); if (!box || !inp.value.trim()) return; tagAdd(box, inp.value); inp.value = ""; const r = box.querySelector(".tag-r"); if (r) r.innerHTML = ""; }
let tagT = null, tagSeq = 0;
function tagSearch(inp) {
  const box = inp.closest(".tagbox"), r = box.querySelector(".tag-r"), q = inp.value.trim();
  clearTimeout(tagT); if (q.length < 2) { r.innerHTML = ""; return; }
  tagT = setTimeout(async () => {
    const my = ++tagSeq; const d = await getJSON(`/api/search?q=${encodeURIComponent(q)}`).catch(() => ({ results: [] }));
    if (my !== tagSeq || inp.value.trim() !== q) return;
    const rs = (d.results || []).filter(x => x.symbol).slice(0, 6);
    r.innerHTML = rs.map(x => `<li><button type="button" data-tag="${esc(x.symbol)}">${x.site ? logo(x.site, 22) : ""}<span><b>${esc(x.name)}</b><small>${esc([x.symbol, x.exchange].filter(Boolean).join(" · "))}</small></span></button></li>`).join("");
  }, 250);
}
view.addEventListener("keydown", e => {
  const inp = e.target.closest && e.target.closest(".tag-in"); if (!inp) return;
  if (e.key === "Enter" || (e.key === "," && !/\([^)]*$/.test(inp.value))) { e.preventDefault(); tagCommit(inp); }
  else if (e.key === "Backspace" && !inp.value) { const last = inp.closest(".tagbox").querySelector(".tag:last-child"); if (last) { last.remove(); tagSync(inp.closest(".tagbox")); } }
});
view.addEventListener("input", e => { const inp = e.target.closest && e.target.closest(".tag-in"); if (inp && inp.closest(".tagbox").dataset.search) tagSearch(inp); });
view.addEventListener("paste", e => {
  const inp = e.target.closest && e.target.closest(".tag-in"); if (!inp) return;
  const t = (e.clipboardData || window.clipboardData).getData("text");
  if (/[,;\n]/.test(t)) { e.preventDefault(); tagAdd(inp.closest(".tagbox"), inp.value + t); inp.value = ""; }
});
view.addEventListener("focusout", e => { const inp = e.target.closest && e.target.closest(".tag-in"); if (inp) setTimeout(() => { if (document.activeElement !== inp && !inp.closest(".tagbox").contains(document.activeElement)) tagCommit(inp); }, 150); });
view.addEventListener("click", e => {
  const x = e.target.closest(".tag-x");
  if (x) { const box = x.closest(".tagbox"); x.closest(".tag").remove(); tagSync(box); box.querySelector(".tag-in").focus(); return; }
  const pick = e.target.closest("[data-tag]");
  if (pick) { const box = pick.closest(".tagbox"), inp = box.querySelector(".tag-in"); tagAdd(box, pick.dataset.tag); inp.value = ""; box.querySelector(".tag-r").innerHTML = ""; inp.focus(); }
  const tb = e.target.closest(".tagbox"); if (tb && e.target === tb) tb.querySelector(".tag-in").focus();
});

function editForm(setupMode) {
  const p = profile || normalise({});
  return `<form id="editForm" novalidate>${FIELDS.filter(([k]) => k !== "competitors").map(([k, label, type]) => `
    <label class="f" for="f_${k}">${esc(label)}</label>
    ${type === "watch" ? `<div class="wchips" id="formChips">${wchipsHtml(p[k])}</div><button type="button" class="btn small ghost" data-act="watchform" style="margin-top:8px">Add or remove rivals</button><textarea class="in" id="f_${k}" name="${k}" hidden>${esc(W.watchText(p[k]))}</textarea>`
      : type === "list" ? tagboxHtml(k, p[k] || [])
      : type === "bets" ? `<textarea class="in" id="f_${k}" name="${k}" rows="4" placeholder="Hyderabad discovery lab | Syngene, Sai Life Sciences | discovery chemistry">${esc((p[k] || []).join("\n"))}</textarea><div class="hint">Each one gets its own section in Your Industry, and its rivals join Competitor Watch.</div>`
      : `<input class="in" id="f_${k}" name="${k}" value="${esc(p[k] || "")}" autocomplete="off">`}
    ${type === "list" ? `<div class="hint">${TAG_SEARCH[k] ? "Search, then tap a company to add its stock." : "Type one and press Enter to add it."}</div>` : ""}`).join("")}
    <div class="err" id="editErr" role="alert"></div>
    <button class="btn block" style="margin-top:16px" type="submit">${setupMode ? "Save and open my Dossier" : "Save changes"}</button></form>`;
}

PAGES.manual = () => `
  <p class="meta"><a href="#setup" class="linkbtn">← Back</a></p>
  <div class="page-head"><div class="kicker">Set up</div><h2>Tell Dossier about you</h2>
  <p class="lede">Name, role, company, industry and city are needed. The rest makes your brief sharper.</p></div>
  ${editForm(true)}${foot()}`;


// ---------- competitor watch ----------
let watchDays = 30, watchView = "profiles", watchData = null, watchMoves = [], coData = null;
const WATCH_TTL = 15 * 60 * 1000;

PAGES.watch = () => {
  const list = watchList();
  return `
  <p class="meta"><a href="#desks" class="linkbtn">← Desks</a></p>
  <div class="page-head"><div class="kicker">Rivals</div><h2>Competitor Watch</h2>
  <p class="lede">${list.length ? `${list.length} rivals, searched live from verified sources: deals, leadership, launches, AI and technology, results and share moves.` : "Pick up to 20 rivals and Dossier tracks everything they do."}</p></div>
  ${list.length ? `
  <div class="btnrow"><button class="btn" data-act="watchai">Brief me on my rivals</button><button class="btn ghost" data-act="watchedit">Edit list</button></div>
  <div class="seg" role="group" aria-label="View" style="margin-top:18px">${[["profiles", "Profiles"], ["topic", "By topic"], ["company", "By company"]].map(([v, l]) => `<button data-act="watchview" data-v="${v}" aria-pressed="${watchView === v}">${l}</button>`).join("")}</div>
  ${watchView === "profiles" ? "" : `<div class="seg" role="group" aria-label="Period" style="margin-top:10px">${[[7, "Last 7 days"], [30, "Last 30 days"]].map(([d, l]) => `<button data-act="watchdays" data-d="${d}" aria-pressed="${watchDays === d}">${l}</button>`).join("")}</div>`}
  <div id="watchBox">${skeleton(10)}</div>` : `
  <div class="btnrow"><button class="btn" data-act="watchaifill">Ask my AI to list my rivals</button><button class="btn ghost" data-act="watchedit">Type them in</button></div>
  <p class="meta" style="margin-top:12px">Your AI replies with one line per rival. Copy its reply, tap <b>Type them in</b> and paste.</p>`}
  ${foot()}`;
};

async function fetchWatch(force) {
  const list = watchList();
  const k = `${CACHE_V}watch:${watchDays}:${W.watchText(list)}`;
  const hit = memo[k] || (() => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } })();
  if (!force && hit && Date.now() - hit.at < WATCH_TTL && !(hit.failed || []).length && hit.items.length) return (memo[k] = hit);
  const g = guard(profile);
  const own = [...W.ownWords(list), ownWord(profile.company)].filter(Boolean).join(",");
  const failed = new Set(), field = W.fieldWords(profile);
  // Run the searches for some rivals over a window, keep what belongs to them and matters to the reader.
  const gather = async (cis, days) => {
    const jobs = cis.flatMap(ci => W.watchSearches(list[ci], profile).map(q => ({ q, ci })));
    const batches = [], items = [];
    for (let i = 0; i < jobs.length; i += 8) batches.push(jobs.slice(i, i + 8));
    await Promise.all(batches.map(async b => {
      try {
        const url = `/api/news?${b.map(j => `q=${encodeURIComponent(j.q)}`).join("&")}&days=${days}&n=20&own=${encodeURIComponent(own)}`;
        let data = await newsJSON(url);
        if ((data.results || []).some(r => r.error)) { await new Promise(r => setTimeout(r, 900)); data = await newsJSON(url).catch(() => data); }
        b.forEach(j => {
          const r = (data.results || []).find(x => x.q === j.q.replace(/\s+/g, " ").trim());
          (r ? r.items : []).forEach(it => { if (W.belongs(it.title, list[j.ci], g)) items.push({ ...it, ci: j.ci }); });
        });
      } catch { b.forEach(j => failed.add(j.ci)); }
    }));
    return items;
  };
  const seen = new Set(hiddenSet), out = [];
  const take = items => items.sort((a, b) => (b.time || 0) - (a.time || 0)).forEach(it => {
    const key = it.title.toLowerCase().slice(0, 70);
    if (seen.has(key)) return; seen.add(key);
    const c = list[it.ci], cat = W.classify(it.title), r = W.rate(it.title, cat, field, W.names(c));
    // General chatter with no link to the reader's field is left out.
    if (r.score < 2) return;
    out.push({ ...it, company: W.names(c)[0], label: W.names(c)[0], cat, score: r.score, why: r.why });
  });
  take(await gather(list.map((_, ci) => ci), watchDays));
  // Rivals with nothing in the window: look back 90 days, so the reader still sees their latest news.
  const quiet = list.map((_, ci) => ci).filter(ci => !failed.has(ci) && !out.some(x => x.ci === ci));
  if (quiet.length && watchDays < 90) take(await gather(quiet, 90));
  out.sort((a, b) => (b.time || 0) - (a.time || 0));
  const res = { at: Date.now(), items: clusterItems(out), failed: [...failed] };
  if (!failed.size) { memo[k] = res; try { sessionStorage.setItem(k, JSON.stringify(res)); } catch {} }
  return res;
}

let watchSeq = 0;
async function fillWatch(force) {
  if (!$("watchBox")) return;
  const my = ++watchSeq;
  if (!coData) coData = await getJSON("/data/companies.json").catch(() => ({ companies: [] }));
  let d; try { d = await fetchWatch(force); } catch { d = { items: [], failed: [] }; }
  // Only the latest request draws, so a slow 30-day search can't replace the 7-day results you asked for after it.
  if (my !== watchSeq) return;
  watchData = d; renderWatch();
}

function renderWatch() {
  const box = $("watchBox"); if (!box || !watchData) return;
  const list = watchList();
  const items = watchData.items;
  const block = (title, its, sub, empty) => `<div class="section-title"><h3>${esc(title)}</h3>${sub ? `<span class="meta">${esc(sub)}</span>` : ""}</div>
    ${its.length ? `<ul class="stories">${its.map((it, k) => storyLi(it, watchView === "topic", k >= 3, isWide() && k === 0)).join("")}</ul>${its.length > 3 ? `<button class="linkbtn" data-act="more">Show ${its.length - 3} more</button>` : ""}` : `<p class="empty">${empty}</p>`}`;
  let html;
  const ranked = arr => [...arr].sort((a, b) => (b.time || 0) - (a.time || 0));
  if (watchView === "profiles") html = profilesHtml(list, items);
  else if (watchView === "topic") {
    const top = [...items].sort((a, b) => b.score - a.score || (b.time || 0) - (a.time || 0)).slice(0, 5).sort((a, b) => (b.time || 0) - (a.time || 0));
    const topKeys = new Set(top.map(i => i.link));
    html = top.length ? `<div class="section-title"><h3>Top for you</h3><span class="meta">most relevant to ${esc(profile.company)}</span></div><ul class="stories">${top.map(it => storyLi(it, true)).join("")}</ul>` : `<p class="empty">No verified news about your rivals in this period.</p>`;
    html += W.CATS.map(c => { const its = ranked(items.filter(i => i.cat === c.id && !topKeys.has(i.link))); return its.length ? block(c.name, its, `${its.length} more`, "") : ""; }).join("");
    const quiet = list.filter((c, ci) => !items.some(i => i.ci === ci)).map(c => W.names(c)[0]);
    if (quiet.length) html += `<p class="note">Quiet in the press: ${esc(quiet.join(", "))}. Open <b>By company</b> for a deeper search on each.</p>`;
  } else {
    const busy = list.map((c, ci) => ci).filter(ci => items.some(i => i.ci === ci));
    const still = list.map((c, ci) => ci).filter(ci => !busy.includes(ci));
    html = busy.map(ci => {
      const c = list[ci], its = ranked(items.filter(i => i.ci === ci));
      return `<div class="section-title"><h3 class="h-logo">${logo(c.site, 26)}${esc(W.names(c).join(" / "))}</h3><button data-act="watchone" data-ci="${ci}">What are they up to?</button></div>
        ${c.site ? `<p class="meta" style="margin:2px 0 0"><a href="https://${esc(c.site)}" target="_blank" rel="noopener">${esc(c.site)}</a>${c.ticker ? ` · ${esc(c.ticker)}` : ""}</p>` : ""}
        <ul class="stories">${its.map((it, k) => storyLi(it, false, k >= 3, isWide() && k === 0)).join("")}</ul>${its.length > 3 ? `<button class="linkbtn" data-act="more">Show ${its.length - 3} more</button>` : ""}`;
    }).join("");
    // Rivals the press hasn't covered in 90 days: one compact list, each with a one-tap deeper search.
    if (still.length) html += `<div class="section-title"><h3>Quiet in the press</h3><span class="meta">no coverage in 90 days</span></div>
      <ul class="kp">${still.map(ci => { const c = list[ci]; return `<li>${logo(c.site, 28)}<div><b>${esc(W.names(c)[0])}</b><span>${c.site ? `<a href="https://${esc(c.site)}" target="_blank" rel="noopener">${esc(c.site)}</a>` : "Private company"}</span></div>
        <button class="btn small ghost" data-act="watchone" data-ci="${ci}">What are they up to?</button></li>`; }).join("")}</ul>`;
  }
  box.innerHTML = html + `<p class="meta" style="margin-top:14px"><button class="linkbtn" data-act="watchshare">Share this list</button></p>`;
}

// Quotes for every listed rival (and the reader's own company), in batches of 16.
async function rivalQuotes(force) {
  const rows = (profile.watch || []).filter(c => c.ticker).map(c => ({ name: W.names(c)[0], ticker: c.ticker }));
  if (profile.company_ticker && !profile.sample) rows.push({ name: `${profile.company} (you)`, ticker: profile.company_ticker, own: true });
  const syms = [...new Set(rows.map(r => r.ticker))];
  const qs = [];
  for (let i = 0; i < syms.length; i += 16) qs.push(...await fetchQuotes(syms.slice(i, i + 16), force).catch(() => []));
  return rows.map(r => ({ ...r, q: qs.find(q => q.symbol === r.ticker) }));
}
async function rivalMoves(days, force) {
  return (await rivalQuotes(force)).map(r => ({ ...r, pct: W.move(r.q, days) })).filter(r => r.pct != null).sort((a, b) => b.pct - a.pct);
}
async function fillWatchMoves(force) {
  const box = $("watchMoves"); if (!box) return;
  const list = profile.watch || [];
  const rows = list.filter(c => c.ticker).map(c => ({ name: W.names(c)[0], ticker: c.ticker }));
  if (profile.company_ticker && !profile.sample) rows.push({ name: `${profile.company} (you)`, ticker: profile.company_ticker, own: true });
  if (!rows.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="section-title"><h3>Share market reaction</h3><span class="meta">loading…</span></div>`;
  watchMoves = await rivalMoves(watchDays, force);
  if (!$("watchMoves")) return;
  if (!watchMoves.length) { box.innerHTML = `<div class="section-title"><h3>Share market reaction</h3></div><p class="empty">Couldn't load share prices right now.</p>`; return; }
  const span = Math.max(5, ...watchMoves.map(m => Math.abs(m.pct)));
  box.innerHTML = `<div class="section-title"><h3>Share market reaction</h3><span class="meta">last ${watchDays} days</span></div>
    <ol class="moves">${watchMoves.map(m => { const flat = Math.abs(m.pct) < 0.05, up = m.pct > 0, w = Math.abs(m.pct) / span * 50; return `<li class="${m.own ? "own" : ""}">
      <span class="mv-n">${esc(m.name)}</span>
      <span class="mv-b"><i style="${up ? `left:50%;width:${w}%` : `right:50%;width:${w}%`}"></i></span>
      <b class="mv-v ${flat ? "" : up ? "up" : "down"}">${flat ? "0.0" : `${up ? "+" : "−"}${fmt(Math.abs(m.pct), 1)}`}%</b></li>`; }).join("")}</ol>
    <p class="note">Daily closes from Yahoo Finance; may be delayed. Private rivals have no share price.</p>`;
}

// Rivals are added by searching: type a name, pick it, and its website and ticker fill in. Pasting a list still works.
let editList = [];
// Who each rival is: leaders, India presence, labs, customers, and its latest story.
// A rival's profile: by website when we have one, otherwise by name, where one name must be the other
// plus whole extra words ("Eurofins" and "Eurofins Scientific"), never just a shared first word ("Charles").
function coProfile(c) {
  const all = (coData && coData.companies) || [], site = String(c.site || "").toLowerCase().replace(/^www\./, "");
  if (site) { const bySite = all.find(x => x.site === site); if (bySite) return bySite; }
  const norm = n => String(n || "").toLowerCase().replace(/\b(limited|ltd|inc|plc|sa|ag|group|holdings|corporation|corp)\b\.?/g, "").replace(/\s+/g, " ").trim();
  const k = norm(W.names(c)[0] || c.name); if (!k) return null;
  const hit = all.find(x => { const n = norm(x.name); return n === k || n.startsWith(k + " ") || k.startsWith(n + " "); });
  return hit && (!site || !hit.site || hit.site === site) ? hit : null;
}
function profileCard(c, latest, own, ci) {
  const pr = coProfile(c), name = pr ? pr.name : W.names(c)[0], site = c.site || (pr && pr.site) || "";
  const ppl = pr ? [pr.ceo && `<b>${esc(pr.ceo.name)}</b> <span>${esc(pr.ceo.title)}</span>`, ...(pr.leaders || []).map(l => `<b>${esc(l.name)}</b> <span>${esc(l.title)}</span>`)].filter(Boolean) : [];
  const ind = pr && pr.india;
  const news = latest ? `<div class="pc-news"><span class="kicker">Latest</span><a href="${esc(safeUrl(latest.link))}" target="_blank" rel="noopener">${boldNames(esc(W.cleanTitle(latest.title)))}</a><span class="meta">${esc(latest.source)} · ${esc(timeAgo(latest.time))}</span></div>` : `<div class="pc-news"><span class="kicker">Latest</span><span class="meta">No coverage from verified sources in the last 90 days.</span></div>`;
  return `<article class="pcard${own ? " own" : ""}">
    <header>${site ? logo(site, 36) : `<span class="logo-ph big">${esc(name[0])}</span>`}<div><h3>${esc(name)}${own ? ` <span class="tag">You</span>` : ""}</h3><p class="meta">${esc([pr && pr.hq, c.ticker, site].filter(Boolean).join(" · "))}</p></div></header>
    ${pr ? `<p class="pc-what">${esc(pr.what)}</p>${pr.scale ? `<p class="pc-scale">${boldFacts(esc(pr.scale))}</p>` : ""}
    <dl class="pc-dl">
      ${ppl.length ? `<div><dt>Leaders</dt><dd><ul class="pc-ppl">${ppl.map(x => `<li>${x}</li>`).join("")}</ul></dd></div>` : ""}
    </dl><details class="pc-more"${isWide() ? " open" : ""}><summary>India, labs and customers</summary><dl class="pc-dl">
      <div class="pc-in"><dt>In India</dt><dd>${ind && ind.head ? `<p><b>${esc(ind.head.name)}</b> <span>${esc(ind.head.title)}</span></p>` : ""}${ind && ind.sites && ind.sites.length ? `<ul>${ind.sites.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="meta">No India operations found.</p>`}${ind && ind.note ? `<p class="meta">${esc(ind.note)}</p>` : ""}</dd></div>
      <div><dt>Labs</dt><dd>${esc(pr.labs)}</dd></div>
      <div><dt>Customers</dt><dd>${esc(pr.customers)}</dd></div>
    </dl></details>` : `<p class="meta">No profile on file yet.</p>`}
    ${own ? "" : news}
    <footer>${pr ? `<details><summary>Sources</summary>${pr.sources.map(u => { let h = u; try { h = new URL(u).hostname.replace(/^www\./, ""); } catch {} return `<a href="${esc(safeUrl(u))}" target="_blank" rel="noopener">${esc(h)}</a>`; }).join(" · ")}</details>` : ""}${ci != null ? `<button class="linkbtn" data-act="watchone" data-ci="${ci}">What are they up to?</button>` : ""}</footer>
  </article>`;
}
function profilesHtml(list, items) {
  const newest = ci => ranked1(items.filter(i => i.ci === ci))[0];
  const me = { name: profile.company, site: siteFor(profile.company) || "", ticker: profile.company_ticker || "" };
  const cards = list.map((c, ci) => ({ c, ci, t: (newest(ci) || {}).time || 0 }));
  return `<p class="meta" style="margin-top:14px">Leaders, India presence, labs and customers from each company's own site and filings, checked ${esc(coData && coData.updated ? new Date(coData.updated + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "")}. Rivals with the newest news come first.</p>
    <div class="pgrid">${profileCard(me, null, true)}${cards.sort((a, b) => b.t - a.t).map(x => profileCard(x.c, newest(x.ci), false, x.ci)).join("")}</div>`;
}
const ranked1 = arr => [...arr].sort((a, b) => (b.time || 0) - (a.time || 0));
let watchIntoForm = false;
function watchEditSheet(text, intoForm = false) {
  watchIntoForm = intoForm;
  editList = W.parseWatch(text);
  openSheet(`<h3 id="sheetTitle">Your rivals</h3>
    <p class="sub">Search for a company and tap it to add. Up to ${W.WATCH_MAX}.</p>
    <div class="cpick"><input class="in" id="coSearch" placeholder="Search companies" autocomplete="off" aria-label="Search companies"><ul class="cpick-r" id="coResults" role="listbox"></ul></div>
    <ul class="erows" id="editRows"></ul>
    <details class="paste"><summary>Paste a list instead</summary>
      <p class="meta">One per line: <b>Name | website | ticker</b>. Website and ticker are optional.</p>
      <textarea class="in" id="watchText" style="min-height:160px;width:100%">${esc(text)}</textarea></details>
    <label class="f" for="ownTicker">Your company's ticker (optional, for comparison)</label>
    <input class="in" id="ownTicker" value="${esc(intoForm ? ($("f_company_ticker") || {}).value || "" : (profile && profile.company_ticker) || "")}" placeholder="e.g. ALQ.AX" autocomplete="off">
    <div class="err" id="watchErr" role="alert"></div>
    <div class="btnrow" style="margin-top:12px"><button class="btn" data-sact="watchsave">Save list</button><button class="btn ghost" data-sact="watchaifill">Ask my AI for the list</button></div>`);
  drawEditRows();
  const inp = $("coSearch"); let t = null, seq = 0;
  inp.addEventListener("input", () => {
    clearTimeout(t); const q = inp.value.trim(), box = $("coResults");
    if (q.length < 2) { box.innerHTML = ""; return; }
    t = setTimeout(async () => {
      const my = ++seq; box.innerHTML = `<li class="meta">Searching…</li>`;
      const d = await getJSON(`/api/search?q=${encodeURIComponent(q)}`).catch(() => ({ results: [] }));
      if (my !== seq) return;
      const rs = d.results || [];
      box.innerHTML = rs.length ? rs.map((r, i) => `<li><button type="button" data-pick="${i}">${r.site ? logo(r.site, 22) : ""}<span><b>${esc(r.name)}</b><small>${esc([r.symbol && `${r.symbol}${r.exchange ? ` · ${r.exchange}` : ""}`, r.site, !r.symbol && "Private"].filter(Boolean).join(" · "))}</small></span></button></li>`).join("")
        + `<li><button type="button" data-pick="typed"><span><b>Add "${esc(q)}" as typed</b><small>Not in the list? Add it by name</small></span></button></li>`
        : `<li><button type="button" data-pick="typed"><span><b>Add "${esc(q)}"</b><small>No match found; add it by name</small></span></button></li>`;
      box.onclick = e => {
        const b = e.target.closest("[data-pick]"); if (!b) return;
        const r = b.dataset.pick === "typed" ? { name: q, site: "", symbol: "" } : rs[+b.dataset.pick];
        if (editList.length >= W.WATCH_MAX) { $("watchErr").textContent = `That's ${W.WATCH_MAX} already. Remove one first.`; return; }
        const dup = editList.find(c => c.name.toLowerCase() === r.name.toLowerCase() || (r.symbol && c.ticker === r.symbol) || (r.site && c.site === r.site));
        if (dup) { $("watchErr").textContent = `${W.names(dup)[0]} is already in your list.`; inp.value = ""; box.innerHTML = ""; return; }
        $("watchErr").textContent = "";
        editList.push({ name: r.name.slice(0, 80), site: r.site || "", ticker: r.symbol || "" });
        inp.value = ""; box.innerHTML = ""; drawEditRows(); inp.focus();
      };
    }, 250);
  });
  $("watchText").addEventListener("input", () => { editList = W.parseWatch($("watchText").value); drawEditRows(false); });
}
function drawEditRows(sync = true) {
  const box = $("editRows"); if (!box) return;
  box.innerHTML = editList.length ? editList.map((c, i) => `<li>${c.site ? logo(c.site, 24) : `<span class="logo-ph">${esc(c.name[0] || "?")}</span>`}<div><b>${esc(c.name)}</b><small>${esc([c.ticker, c.site].filter(Boolean).join(" · ") || "Private company")}</small></div><button type="button" class="x" data-rm="${i}" aria-label="Remove ${esc(c.name)}">×</button></li>`).join("") : `<li class="meta">No rivals yet. Search above to add them.</li>`;
  box.onclick = e => { const b = e.target.closest("[data-rm]"); if (!b) return; editList.splice(+b.dataset.rm, 1); drawEditRows(); };
  if (sync && $("watchText")) $("watchText").value = W.watchText(editList);
}

function saveWatch(list, own) {
  // The saved list is now the rivals list: the setup card's competitors no longer fill in when it's empty.
  setProfile({ ...profile, watch: list, competitors: list.map(c => W.names(c)[0]), company_ticker: own != null ? own : profile.company_ticker });
}

// A shared link like #watchset=... loads a list onto this phone.
function applyImport() {
  const imp = W.readImport(location.hash);
  if (!imp) return false;
  if (!profile) { store("dossier.pendingWatch", imp); history.replaceState(null, "", "#setup"); toast("Set up your Dossier first; your rivals list will be added."); return false; }
  saveWatch(imp.list, imp.own || profile.company_ticker);
  history.replaceState(null, "", "#watch");
  toast(`Added ${imp.list.length} rivals to Competitor Watch.`, 4000);
  return true;
}

// ---------- router ----------
// Retired tools: old links land on Desks.
const RETIRED = new Set(["lab", "costs"]);
const NEEDS_PROFILE = new Set(["front", "desks", "markets", "prep", "ask", "week", "group", "profile", "watch", "earnings", "deals", "expansion", "reports", "world", "lab", "costs", "rates"]);
let route = "";

let shownAt = Date.now();
// A phone keeps the app open in the background for hours. When it comes back after the news has gone stale, load it again.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && team) syncTeam();
  if (document.visibilityState !== "visible" || Date.now() - shownAt < NEWS_TTL) return;
  if (route === "front" || route === "watch" || route === "rates" || route.startsWith("desk-")) { const y = scrollY; go(); requestAnimationFrame(() => scrollTo(0, y)); }
});
const stampMast = () => { const m = $("mastEdition"); if (m && profile) m.textContent = route === "front" && $("refT") ? `${profile.city} edition · Updated ${timeAgo(shownAt)}` : `${profile.city} edition`; };
setInterval(() => { const t = $("refT"); if (t) t.textContent = `Updated ${timeAgo(shownAt)}`; stampMast(); }, 30000);
// Phones: Refresh lives in the masthead as an icon; it presses the page's own Refresh button.
$("refBtnM").addEventListener("click", () => {
  const b = $("refBtnM"); b.classList.add("spin"); setTimeout(() => b.classList.remove("spin"), 900);
  const r = view.querySelector(".refbtn"); if (r) r.click(); else go();
});
// Going back returns you to where you were on that page; anything else starts at the top.
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const SCROLLS = {}; let navIdx = 0;
addEventListener("hashchange", e => { try { SCROLLS[new URL(e.oldURL).hash || "#front"] = scrollY; } catch {} }, true);
function restoreScroll() {
  const st = history.state || {}, back = st.i != null && st.i < navIdx;
  if (st.i == null) { navIdx++; try { history.replaceState({ ...st, i: navIdx }, ""); } catch {} } else navIdx = st.i;
  const y = back ? SCROLLS[location.hash || "#front"] || 0 : 0;
  scrollTo(0, y);
  if (y) { let n = 0; const t = setInterval(() => { if (document.documentElement.scrollHeight >= y + innerHeight || ++n > 25) { scrollTo(0, y); clearInterval(t); } }, 100); }
}
function go() {
  shownAt = Date.now();
  if (mTimer && !/^markets/.test((location.hash || "").slice(1))) { clearInterval(mTimer); mTimer = null; }
  let r = (location.hash || "").replace(/^#/, "") || (profile ? "front" : "setup");
  if (r.startsWith("join=")) { joinCode = r.slice(5).replace(/[^A-Za-z0-9_-]/g, ""); r = "join"; }
  if (r.startsWith("copy=")) { try { copyData = JSON.parse(unb64u(r.slice(5))); } catch { copyData = null; } r = "copy"; }
  if (!profile && (NEEDS_PROFILE.has(r) || r.startsWith("desk-"))) r = "setup";
  if (RETIRED.has(r)) { history.replaceState(null, "", "#desks"); r = "desks"; }
  if (r.startsWith("desk-")) { const old = r.slice(5), now = LEGACY[old] || old; if (now === "rivals") { history.replaceState(null, "", "#watch"); r = "watch"; } else if (now !== old) { history.replaceState(null, "", `#desk-${now}`); r = `desk-${now}`; } }
  if (r.startsWith("desk-") && !DESKS.some(d => d.id === r.slice(5))) { history.replaceState(null, "", "#desks"); r = "desks"; }
  route = r; REG = [];
  const html = r.startsWith("desk-") ? deskPage(r.slice(5)) : (PAGES[r] || PAGES[profile ? "front" : "setup"])();
  const refresh = profile && !["setup", "manual", "profile", "prep", "ask", "join", "copy", "reports"].includes(r) ? `<div class="refbar"><span class="meta" id="refT">Updated just now</span><button class="refbtn" data-act="refreshall" aria-label="Refresh news and prices"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>Refresh</button></div>` : "";
  view.innerHTML = `<div class="page page-${esc(r.startsWith("desk-") ? "desk" : r)}">${refresh}${html}</div>`;
  const tab = r.startsWith("desk-") || ["watch", "week", "group", "earnings", "rates", "world", "deals", "expansion", "lab", "costs", "reports"].includes(r) ? "desks" : r;
  document.querySelectorAll(".tabs a").forEach(a => a.dataset.tab === tab ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  $("tabs").hidden = !profile || r === "setup" || r === "manual";
  renderSide(tab);
  $("avatar").hidden = !profile;
  if (profile) $("avatar").textContent = initials(profile);
  $("mastEdition").textContent = profile ? `${profile.city} edition` : "Private morning brief";
  $("refBtnM").hidden = !view.querySelector(".refbtn");
  stampMast();
  $("lensBtn").hidden = true;
  document.title = r === "front" || r === "setup" ? "Dossier · Your private morning brief" : `Dossier · ${(view.querySelector("h2") || {}).textContent || ""}`;
  restoreScroll();
  applyMask();
  if (profile && r !== "setup") logAct(`Opened ${(view.querySelector("h2") || {}).textContent || r}`);
  if (r === "join") fillJoin();
  if (r === "profile") fillTeamCard();
  if (r === "front") { fillFront(); if (isWide()) { fillSide(); fillCal(); } }
  if (r.startsWith("desk-")) fillDesk(r.slice(5));
  if (r === "earnings") fillEarnings();
  if (r === "rates") fillRates();
  if (r === "world") { drawMap(); fillRegion(); fillFx(); }
  if (r === "watch") fillWatch();
  if (r === "deals") fillDeals();
  if (r === "expansion") fillExpansion();
  if (r === "lab") fillLab();
  if (r === "costs") fillCosts();
  if (r === "reports") fillReport();
  if (r === "markets") fillMarkets();
}

function nav(h) { if (location.hash === h) go(); else location.hash = h; }

// ---------- shared team ----------
// A team is one shared setup (company, rivals, lines of business, regions) that everyone invited sees and can edit.
// Personal things stay on each phone: your name, your title, your AI app, light or dark, stories you hide.
const TEAMK = "dossier.team.v1", OWNK = "dossier.own.v1";
let team = load(TEAMK, null), teamOn = null, teamSaveT = null, teamSaveP = null;
async function teamApi(action, body = {}) {
  const r = await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || "Couldn't reach team storage."); e.status = r.status; e.off = d.off; e.team = d.team; throw e; }
  return d;
}
const teamAuth = () => ({ teamId: team.teamId, memberId: team.memberId, token: team.token });
async function teamEnabled() { if (teamOn == null) { const v = await teamApi("status").then(d => !!d.enabled).catch(() => null); if (v == null) return false; teamOn = v; } return teamOn; }
function keepTeam(t) {
  team = { ...team, name: t.name, invite: t.invite, members: t.members, rev: t.rev || 0, updatedAt: t.updatedAt, updatedBy: t.updatedBy, base: team.base || t.profile };
  store(TEAMK, team);
}
// The team's setup, with this person's own name and title on top.
function applyTeamProfile(tp) {
  const p = normalise({ ...tp, name: team.me, role: (profile && profile.role) || team.role || "Team member", lensRole: "team" });
  setProfile(p, false);
}
// Is the person typing into a form right now? Then a background update mustn't redraw the page under them.
const busyTyping = () => { const a = document.activeElement; return !!(a && a.closest && a.closest("form, .sheet") && /INPUT|TEXTAREA|SELECT/.test(a.tagName)); };
async function syncTeam(quiet) {
  if (!team) return;
  if (load(PENDK, null)) await flushTeam();
  try {
    const { team: t } = await teamApi("get", teamAuth());
    if (teamSaveT || load(PENDK, null)) return; // our own change is on its way; take theirs after it lands
    const changed = (t.rev || 0) !== (team.rev || 0) || t.updatedAt !== team.updatedAt;
    const people = (team.members || []).map(m => m.id).join() !== (t.members || []).map(m => m.id).join();
    keepTeam(t);
    if (changed) { team.base = t.profile; store(TEAMK, team); applyTeamProfile(t.profile); if (!quiet) toast(`Updated by ${t.updatedBy}.`); }
    if ((changed || people) && !busyTyping()) go(); else renderSide();
  } catch (e) {
    if (e.status === 403 || e.status === 404) leftTeam(e.message);
  }
}
// Leave the team on this phone only (used when someone sets up a fresh profile of their own while in a team).
function quitTeamLocally() {
  if (!team) return;
  teamApi("leave", teamAuth()).catch(() => {});
  team = null; try { localStorage.removeItem(TEAMK); localStorage.removeItem(OWNK); localStorage.removeItem(PENDK); } catch {}
}
function leftTeam(msg) {
  const own = load(OWNK, null);
  team = null; try { localStorage.removeItem(TEAMK); localStorage.removeItem(OWNK); localStorage.removeItem(PENDK); } catch {}
  if (own) setProfile(normalise(own), false); else { profile = null; try { localStorage.removeItem(KEY); } catch {} }
  toast(msg || "You've left the team.", 4200); nav(profile ? "#front" : "#setup");
}
// Merge my edit into a setup someone else saved meanwhile: fields I changed win; for lists (rivals, regions...)
// my additions and removals are applied on top of theirs, so neither person's change is lost.
function mergeSetup(base, mine, theirs) {
  const out = { ...theirs }, keyOf = x => typeof x === "object" && x ? String(x.name || JSON.stringify(x)).toLowerCase() : String(x).toLowerCase();
  for (const k of new Set([...Object.keys(mine || {}), ...Object.keys(base || {})])) {
    const b = base ? base[k] : undefined, m = mine[k];
    if (JSON.stringify(b) === JSON.stringify(m)) continue; // I didn't touch this field
    if (Array.isArray(m) && Array.isArray(theirs[k]) && Array.isArray(b)) {
      const bk = new Set(b.map(keyOf)), mk = new Set(m.map(keyOf));
      const added = m.filter(x => !bk.has(keyOf(x))), removed = new Set(b.filter(x => !mk.has(keyOf(x))).map(keyOf));
      const merged = theirs[k].filter(x => !removed.has(keyOf(x)));
      added.forEach(x => { if (!merged.some(y => keyOf(y) === keyOf(x))) merged.push(x); });
      out[k] = merged;
    } else out[k] = m;
  }
  return out;
}
// A change waiting to be sent is kept on the phone, so a reload, a closed app or a dropped connection doesn't lose it.
const PENDK = "dossier.teampending.v1";
function pushTeam(p) {
  const { name, role, lensRole, sample, ...shared } = p;
  store(PENDK, { profile: shared, base: team.rev || 0, baseProfile: team.base || null });
  clearTimeout(teamSaveT);
  teamSaveT = setTimeout(() => { teamSaveT = null; flushTeam(true); }, 700);
}
let flushing = null;
async function flushTeam(announce) {
  if (flushing) return flushing;
  flushing = (async () => {
    for (let tries = 0; tries < 3; tries++) {
      const pend = load(PENDK, null); if (!pend || !team) return;
      try {
        const { team: t } = await teamApi("save", { ...teamAuth(), profile: pend.profile, base: pend.base });
        try { localStorage.removeItem(PENDK); } catch {}
        keepTeam(t); team.base = t.profile; store(TEAMK, team);
        if (announce) toast(`Saved for everyone in ${t.name}.`);
        return;
      } catch (e) {
        if (e.status === 409 && e.team) {
          // Someone saved first: fold my change into theirs and send again.
          const merged = mergeSetup(pend.baseProfile, pend.profile, e.team.profile);
          store(PENDK, { profile: merged, base: e.team.rev || 0, baseProfile: e.team.profile });
          keepTeam(e.team); applyTeamProfile(merged);
          continue;
        }
        if (e.status === 403 || e.status === 404) { leftTeam(e.message); return; }
        if (announce) toast("Saved on this phone. It will reach the team when you're back online.", 4200);
        return;
      }
    }
  })().finally(() => { flushing = null; });
  return flushing;
}
addEventListener("online", () => { if (team) flushTeam(true); });
addEventListener("pagehide", () => {
  // Leaving the page: send any waiting change straight away (the browser lets this request finish).
  const pend = load(PENDK, null); if (!pend || !team) return;
  try { fetch("/api/team", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save", ...teamAuth(), profile: pend.profile, base: pend.base }) }); } catch {}
});
const forUs = () => team ? "What it means for us" : "What it means for me";
// Before team storage is switched on: a link that copies this setup onto someone else's phone.
const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => decodeURIComponent(escape(atob(String(s).replace(/-/g, "+").replace(/_/g, "/"))));
function copyLink() { const { name, role: r, lensRole, sample, ...rest } = profile; return `${location.origin}/#copy=${b64u(JSON.stringify(rest))}`; }

function setProfile(p, sync = true) {
  if (team && sync) pushTeam(p);
  const pend = load("dossier.pendingWatch", null);
  if (pend && pend.list && !(p.watch || []).length) { p = { ...p, watch: pend.list, company_ticker: p.company_ticker || pend.own || "" }; try { localStorage.removeItem("dossier.pendingWatch"); } catch {} }
  profile = p; store(KEY, p);
  Object.keys(memo).forEach(k => delete memo[k]);
  try { Object.keys(sessionStorage).filter(k => k.startsWith(CACHE_V)).forEach(k => sessionStorage.removeItem(k)); } catch {}
}

// ---------- events ----------
view.addEventListener("click", e => {
  const tp = e.target.closest(".tape");
  if (tp && !e.target.closest("a")) { tp.classList.toggle("paused"); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act;
  if (a === "stock") { openStock(b.dataset.s, b.dataset.n); return; }
  if (a === "story") { const it = REG[+b.dataset.i]; if (it) launch(P.story(profile, it), team ? "What it means for us" : "What it means for you", it.title); }
  else if (a === "len") { prefs.len = b.dataset.len; savePrefs(); view.querySelectorAll("[data-act=len]").forEach(x => x.setAttribute("aria-pressed", x.dataset.len === prefs.len));
    const btn = view.querySelector("[data-act=brief]"); if (btn) { const L = P.LENGTHS[prefs.len]; btn.textContent = `Brief me in ${L.label === "Deep dive" ? "depth" : L.label}`; } }
  else if (a === "brief") briefNow(b);
  else if (a === "desk") { const d = DESKS.find(x => x.id === b.dataset.id); launch(P.deskBrief(profile, d, forPrompt(deskCache[d.id] ? deskItems(deskCache[d.id]) : [])), d.id === "city" ? (profile.city || d.name) : d.name); }
  else if (a === "compare") launch(P.compare(profile), `${profile.company} vs rivals`);
  else if (a === "week") launch(P.week(profile), "Your week ahead");
  else if (a === "group") launch(P.group(forPrompt(frontCache.filter(i => ["economy", "tech"].includes(i.desk)))), "Today's group brief", "Your AI writes a WhatsApp-ready message. Check it before you forward it.");
  else if (a === "marketsai") {
    const lines = lastQuotes.filter(q => q.price != null).map(q => `${q.name || q.symbol}: ${fmt(q.price)} (${q.pct == null ? "n/a" : (q.pct >= 0 ? "+" : "") + fmt(q.pct) + "%"})`).join("; ");
    launch(P.ask(profile, `Explain today's markets for me: what moved, why, and what it means for ${profile.company}. My screen shows: ${lines || "no data loaded"}.`, []), "Today's markets, explained");
  }
  else if (a === "person") launch(P.personBrief(profile, b.dataset.who), `What ${b.dataset.who.split(" (")[0]} has been up to`);
  else if (a === "keypeople") launch(P.keyPeople(profile), "Who to follow in your field", "Your AI lists the people who matter to you. Copy its PEOPLE line back here.");
  else if (a === "untrack") {
    const who = b.dataset.who, k = pname(who);
    const ppl = (profile.people || []).filter(x => pname(x) !== k);
    if (ppl.length !== (profile.people || []).length) setProfile({ ...profile, people: ppl });
    const m = muted(); m.add(k); try { localStorage.setItem(MUTE, JSON.stringify([...m])); } catch {}
    resetPeopleNews(); go(); toast(`Stopped tracking ${who.split("(")[0].trim()}.`);
  }
  else if (a === "unmute") { try { localStorage.removeItem(MUTE); } catch {} resetPeopleNews(); go(); toast("Restored."); }
  else if (a === "rmperson") { const ppl = [...(profile.people || [])]; ppl.splice(+b.dataset.i, 1); setProfile({ ...profile, people: ppl }); go(); toast("Removed."); }
  else if (a === "picklens") { setProfile({ ...profile, lensRole: b.dataset.id }); go(); toast(`Lens set to ${role(b.dataset.id).full}.`); }
  else if (a === "finset") { finSet = b.dataset.set; go(); }
  else if (a === "finsort") { finSort = b.dataset.sort; renderFin(); }
  else if (a === "finai") launch(P.earnings(profile, finRows.filter(r => r.ok).map(r => ({ name: r.name, text: r.text }))), "Results, explained");
  else if (a === "region") { region = b.dataset.id; view.querySelectorAll("[data-act=region]").forEach(x => { x.setAttribute("aria-pressed", x.dataset.id === region); x.classList.toggle("on", x.dataset.id === region); }); fillRegion(); }
  else if (a === "regionai") { const r = REGIONS.find(x => x.id === region); launch(P.regionBrief(profile, r.name, forPrompt(deskCache[`region-${region}`] ? deskItems(deskCache[`region-${region}`]) : [])), r.name); }
  else if (a === "ratesai") launch(P.ratesBrief(profile, (ratesData ? ratesData.banks : []).map(b => `${b.bank}: ${b.measure} ${b.rate}, last move ${b.last}, next meeting ${b.next} (${b.source})`)), "Rates, explained for you");
  else if (a === "watchai") {
    const groups = [...W.CATS, W.OTHER].map(c => ({ name: c.name, items: forPrompt((watchData ? watchData.items : []).filter(i => i.cat === c.id)) }));
    launch(P.watchBrief(profile, groups, watchMoves, watchDays), "Your competitor briefing");
  }
  else if (a === "watchone") { const c = watchList()[+b.dataset.ci]; if (c) launch(P.rivalBrief(profile, `${W.names(c).join(" / ")}${c.site ? ` (${c.site})` : ""}`, watchDays), `What ${W.names(c)[0]} has been up to`); }
  else if (a === "watchdays") { watchDays = +b.dataset.d; go(); }
  else if (a === "watchview") { watchView = b.dataset.v; const y = scrollY; go(); scrollTo(0, y); }
  else if (a === "watchedit") watchEditSheet(W.watchText(ownWatch()));
  else if (a === "watchform") watchEditSheet($("f_watch").value, true);
  else if (a === "watchaifill") launch(P.watchList(profile), "Build my rivals list", "Your AI lists up to 20 rivals, one per line. Copy its reply and paste it into Edit list.");
  else if (a === "watchshare") { copyText(W.importLink(location.origin, profile.watch, profile.company_ticker)); toast("Link copied. Anyone who opens it gets this rivals list.", 4200); }
  else if (a === "dealsai") launch(P.dealsBrief(profile, forPrompt(deskCache.deals ? deskItems(deskCache.deals) : [])), "Deals, explained for you");
  else if (a === "expai") launch(P.expansionBrief(profile, forPrompt(deskCache.expansion ? deskItems(deskCache.expansion) : [])), "Where to expand next");
  else if (a === "theme") { prefs.theme = b.dataset.t; savePrefs(); applyTheme(); view.querySelectorAll("[data-act=theme]").forEach(x => x.setAttribute("aria-pressed", x.dataset.t === prefs.theme)); }
  else if (a === "mask") { prefs.mask = b.checked; savePrefs(); applyMask(); toast(prefs.mask ? "Figures hidden." : "Figures shown."); }
  else if (a === "clearlog") { store(LOGK, []); go(); }
  else if (a === "preset") { const pr = LAB.PRESETS.find(x => x.id === b.dataset.id); labS = { ...pr.s }; labName = pr.name; go(); }
  else if (a === "labai") launch(P.labBrief(profile, labB, labS, LAB.run(labB, labS), labName), "Stress test, explained");
  else if (a === "costai") launch(P.costBrief(profile, costData), "Where to build your team");
  else if (a === "report") { reportId = b.dataset.id; reportText = ""; go(); }
  else if (a === "reportai" && !reportText) toast("Still building the report…");
  else if (a === "reportcopy" && !reportText) toast("Still building the report…");
  else if (a === "reportai") launch(P.reportBrief(profile, REPORTS[reportId].name, reportText), REPORTS[reportId].name);
  else if (a === "reportcopy") { copyText(reportText); toast("Report copied as text."); logAct(`Copied ${REPORTS[reportId].name}`); }
  else if (a === "hide") {
    const li = b.closest("li"), t = storyTitle(li), lab = li ? li.dataset.l : "";
    hiddenSet.add(b.dataset.k); try { localStorage.setItem(HIDE, JSON.stringify([...hiddenSet].slice(-500))); } catch {}
    if (t) { learnSig = L.record(learnSig, "hide", t, lab, followTerms()); saveLearn(); }
    if (li) li.remove(); if (route === "front") renderFront();
    toast("Story hidden.", 5000, { label: "Undo", fn: () => { hiddenSet.delete(b.dataset.k); try { localStorage.setItem(HIDE, JSON.stringify([...hiddenSet].slice(-500))); } catch {} if (t) { learnSig = L.record(learnSig, "unhide", t, lab, followTerms()); saveLearn(); } go(); } });
  }
  else if (a === "learndrop") { dropFollow(b.dataset.term, b.dataset.where); learnSig = L.dismiss(learnSig, `drop:${b.dataset.term}`); saveLearn(); go(); toast(`Stopped following ${b.dataset.term}.`); }
  else if (a === "learnadd") { addFollow(b.dataset.term, b.dataset.as); learnSig = L.dismiss(learnSig, `add:${b.dataset.term}`); saveLearn(); go(); toast(b.dataset.as === "watch" ? `${b.dataset.term} added to your rivals.` : `Now following ${b.dataset.term}.`); }
  else if (a === "learnno") { learnSig = L.dismiss(learnSig, b.dataset.key); saveLearn(); go(); }
  else if (a === "learnreset") { learnSig = L.empty(); saveLearn(); go(); toast("Dossier has forgotten what you read and hid on this device."); }
  else if (a === "cityf") { expCity = expCity === b.dataset.c ? "" : b.dataset.c; renderExpansion(); }
  else if (a === "more") { b.previousElementSibling.querySelectorAll("li[hidden]").forEach(li => (li.hidden = false)); b.remove(); }
  else if (a === "chip") { const q = $("q"); if (q) { q.value = b.textContent; q.focus(); } }
  else if (a === "trend") { frontFilter = frontFilter === b.dataset.t ? "" : b.dataset.t; renderFront(); $("trend").scrollIntoView({ block: "nearest" }); }
  else if (a === "teamcreate") {
    const name = $("teamName").value.trim(), me = $("teamMe").value.trim(), err = $("teamErr");
    if (!name || !me) { err.textContent = "Add a team name and your name."; return; }
    b.disabled = true; b.textContent = "Creating…";
    teamApi("create", { name, me, profile }).then(({ team: t, member }) => {
      store(OWNK, profile);
      team = { teamId: t.id, memberId: member.id, token: member.token, me, role: profile.role, base: t.profile }; keepTeam(t);
      applyTeamProfile(t.profile); go(); toast("Team created. Send the invite link to your people.", 4200);
    }).catch(e => { err.textContent = e.message; b.disabled = false; b.textContent = "Create team and get invite link"; });
  }
  else if (a === "joingo") {
    const me = $("joinName").value.trim(), err = $("joinErr");
    if (!me) { err.textContent = "Add your name so the team knows who joined."; return; }
    b.disabled = true; b.textContent = "Joining…";
    (async () => {
      const { team: t, member } = await teamApi("join", { code: joinCode, me });
      if (team) await teamApi("leave", teamAuth()).catch(() => {}); else if (profile) store(OWNK, profile);
      team = { teamId: t.id, memberId: member.id, token: member.token, me, role: (profile && profile.role) || "Team member", base: t.profile }; keepTeam(t);
      applyTeamProfile(t.profile); history.replaceState(null, "", "#front"); go(); toast(`Welcome to ${t.name}.`, 3600);
    })().catch(e => { err.textContent = /fetch/i.test(e.message) ? "No connection. Check your internet and try again." : e.message; b.disabled = false; b.textContent = "Join team"; });
  }
  else if (a === "teamcopy") { copyText($("teamLink").value); toast("Invite link copied."); }
  else if (a === "teamnew") { teamApi("newlink", teamAuth()).then(({ team: t }) => { keepTeam(t); go(); toast("New link made. The old one no longer works."); }).catch(e => toast(e.message, 4200)); }
  else if (a === "teamrm") {
    if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Remove?"; b.classList.add("armed"); setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = "×"; b.classList.remove("armed"); } }, 3000); return; }
    teamApi("remove", { ...teamAuth(), targetId: b.dataset.id }).then(({ team: t }) => { keepTeam(t); go(); toast(`${b.dataset.n} removed from the team.`); }).catch(e => toast(e.message, 4200));
  }
  else if (a === "teamleave") {
    if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Tap again to leave"; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = "Leave team"; } }, 3000); return; }
    teamApi("leave", teamAuth()).catch(() => {}).finally(() => leftTeam(`You've left ${team ? team.name : "the team"}.`));
  }
  else if (a === "copysetup") { copyText(copyLink()); toast("Setup link copied. Whoever opens it gets your rivals and settings."); }
  else if (a === "copyuse") {
    const me = $("copyName").value.trim(); if (!me) { $("copyErr").textContent = "Add your name."; return; }
    const p = normalise({ ...copyData, name: me, role: (profile && profile.role) || "Team member", lensRole: undefined });
    if (missing(p).length) { $("copyErr").textContent = "This link is missing part of the setup. Ask for it again."; return; }
    setProfile(p); history.replaceState(null, "", "#front"); go(); toast(`Welcome, ${first(p)}.`);
  }
  else if (a === "dealf") { dealFilter = b.dataset.f; renderDeals(); }
  else if (a === "refreshall") {
    // Everything fetched again: news, prices, charts.
    Object.keys(memo).forEach(k => delete memo[k]);
    try { Object.keys(sessionStorage).filter(k => k.startsWith(CACHE_V)).forEach(k => sessionStorage.removeItem(k)); } catch {}
    Object.keys(deskCache).forEach(k => delete deskCache[k]);
    stockMem.clear(); watchData = null;
    toast("Getting the latest news and prices…", 1800); go();
  }
  else if (a === "refresh") {
    if (route === "front") { $("frontNews").innerHTML = skeleton(6); fillFront(true); }
    else if (route.startsWith("desk-")) { $("deskNews").innerHTML = skeleton(6); fillDesk(route.slice(5), true); }
    else if (route === "world") fillRegion(true);
    else if (route === "reports") { $("reportBox").innerHTML = skeleton(10); Object.keys(memo).forEach(k => delete memo[k]); fillReport(); }
    else if (route === "deals") { $("dealsBox").innerHTML = skeleton(8); fillDeals(true); }
    else if (route === "watch") { $("watchBox").innerHTML = skeleton(10); fillWatch(true); }
    else if (route === "expansion") { $("expBox").innerHTML = skeleton(8); fillExpansion(true); }
    else if (route === "earnings") { $("finBox").innerHTML = skeleton(6); fillEarnings(true); }
    else if (route === "markets") { fillQuotes($("mBench"), MARKETS, true); fillRivalQuotes(true); if ($("mWatch")) fillQuotes($("mWatch"), profile.stock_tickers.map(t => [t, t]), true, true); }
    toast("Refreshing…", 1500);
  }
  else if (a === "pickprov") { prefs.provider = b.dataset.id; savePrefs(); view.querySelectorAll("[data-act=pickprov]").forEach(x => x.setAttribute("aria-pressed", x.dataset.id === prefs.provider));
    const n = $("provName"); if (n) n.textContent = (PROVIDERS.find(p => p.id === prefs.provider) || PROVIDERS[0]).name; }
  else if (a === "setupgo") { sendTo(prefs.provider, setupPrompt()); }
  else if (a === "savecard") {
    try { const p = parseCard($("card").value); quitTeamLocally(); setProfile(p); toast(`Welcome, ${first(profile)}. Your Dossier is ready.`); nav("#front"); }
    catch (err) { $("cardErr").textContent = err.message; }
  }
  else if (a === "manual") { location.hash = "#manual"; }
  else if (a === "sample") { quitTeamLocally(); setProfile(normalise(SAMPLE)); nav("#front"); }
  else if (a === "clear") {
    if (b.dataset.armed) {
      if (team) teamApi("leave", teamAuth()).catch(() => {});
      try { Object.keys(localStorage).filter(k => /^dossier|^hidden|^muted/.test(k)).forEach(k => localStorage.removeItem(k)); localStorage.removeItem(KEY); localStorage.removeItem(PREFS); sessionStorage.clear(); } catch {}
      profile = null; team = null; prefs = { provider: "chatgpt", len: "quick" }; applyTheme(); nav("#setup"); toast("Your data has been cleared from this device.");
    }
    else { b.dataset.armed = "1"; b.textContent = "Tap again to clear"; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = "Clear my data"; } }, 4000); }
  }
  else if (a === "install" && deferredInstall) { deferredInstall.prompt(); deferredInstall = null; }
});

view.addEventListener("submit", e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === "prepForm") {
    const who = $("who").value.trim();
    if (!who) { $("prepErr").textContent = "Add who you are meeting."; $("who").focus(); return; }
    $("prepErr").textContent = "";
    launch(P.prep(profile, who, $("purpose").value, $("notes").value.trim()), `Meeting brief: ${who}`);
  } else if (f.id === "askForm") {
    const q = $("q").value.trim();
    if (!q) { $("askErr").textContent = "Type a question first."; $("q").focus(); return; }
    $("askErr").textContent = "";
    launch(P.ask(profile, q, forPrompt(frontCache)), "Your question");
  } else if (f.id === "peopleForm") {
    const add = parsePeople($("addPeople").value);
    if (!add.length) { $("peopleErr").textContent = "Add at least one name, like: Radhika Gupta (Edelweiss AMC)."; return; }
    const ppl = follow(add); go(); toast(`Following ${ppl.length} ${ppl.length === 1 ? "person" : "people"}.`);
  } else if (f.id === "editForm") {
    f.querySelectorAll(".tag-in").forEach(tagCommit);
    const raw = {}; FIELDS.forEach(([k]) => (raw[k] = f.elements[k] ? f.elements[k].value : ""));
    const wl = W.parseWatch(raw.watch);
    raw.competitors = wl.length ? wl.map(c => W.names(c)[0]) : ((profile && profile.competitors) || []);
    const p = normalise({ ...raw, lensRole: profile ? profile.lensRole : undefined }); const m = missing(p);
    if (m.length) { $("editErr").textContent = `Please fill in: ${m.map(k => FIELDS.find(x => x[0] === k)[1].toLowerCase()).join(", ")}.`; return; }
    if (team) { team = { ...team, me: p.name, role: p.role }; store(TEAMK, team); }
    setProfile(p); if (!team) toast("Saved."); nav(route === "manual" ? "#front" : "#profile");
  }
});

view.addEventListener("input", e => {
  const f = e.target.form; if (!f) return;
  const v = parseFloat(e.target.value); if (!isFinite(v)) return;
  const k = e.target.name;
  if (f.id === "labForm") { labS[k.slice(2)] = v; labName = "Custom scenario"; view.querySelectorAll("[data-act=preset]").forEach(x => x.setAttribute("aria-pressed", "false")); renderLab(); }
  else if (f.id === "labBase") { labB[k.slice(2)] = v; store(LABK, labB); renderLab(); }
  else if (f.id === "costForm") { costIn[k] = v; store(CK, costIn); clearTimeout(costT); costT = setTimeout(fillCosts, 400); }
});
let costT;

$("avatar").addEventListener("click", () => (location.hash = "#profile"));
$("sideTog").addEventListener("click", () => { prefs.sideMin = !prefs.sideMin; savePrefs(); setSideMin(prefs.sideMin); });
$("sideFoot").addEventListener("click", e => {
  const b = e.target.closest("[data-side]"); if (!b) return;
  if (b.dataset.side === "lens") $("lensBtn").click();
  else if (b.dataset.side === "theme") { $("themeBtn").click(); renderSide(); }
  else location.hash = "#profile";
});
$("tabs").addEventListener("click", e => {
  const a = e.target.closest("a"); if (!a || a.getAttribute("href") !== location.hash) return;
  e.preventDefault();
  if (scrollY > 0) scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); else go();
});
$("side").addEventListener("click", e => { const t = e.target.closest(".side-links a"); if (t && t.getAttribute("href") === location.hash) { e.preventDefault(); go(); } });
// Crossing the laptop width redraws the page in its other layout.
WIDE.addEventListener?.("change", () => { if (profile && route === "front") go(); });
addEventListener("hashchange", () => { closeSheet(); applyImport(); go(); });

// ---------- install + offline shell ----------
let deferredInstall = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; });
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});

$("mastDate").textContent = P.today();
applyTheme();
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);
setSideMin(!!prefs.sideMin);
applyImport();
go();
if (team) { flushTeam(false).then(() => syncTeam(true)); }
