// Groups headlines that report the same event, so five outlets covering one CEO appointment
// show as one story with "+4 more sources" instead of five rows.

const STOP = new Set(`a an the and or of in on at to for from by with as is are was were be been its it his her their this that these those
after before over under into about amid new news says said report reports reported today latest update updates live week year years
appoints appointed appointment appoint names named name naming joins join joined hires hired elevates elevated promotes promoted
taps tapped picks picked announces announced announce effective designate designated steps down step resigns resigned resignation
quits exit exits retires retire retirement succeed succeeds successor replaces replace replaced takes take took charge role roles position
chief executive officer ceo cfo coo cto md managing director chairman chairperson chair president head heads leader leadership
board member members market markets business india indian global group limited ltd inc plc company firm unit arm
from will would could may might new-ceo interim acting deputy senior vice vp evp svp country regional region operations
share shares stock stocks percent pc rs cr crore crores lakh million billion bn mn us usd inr`.split(/\s+/));

// The words that make a headline about one particular event: names, places, numbers, specific nouns.
export function storyWords(title) {
  const t = String(title || "").replace(/\s+[-–—|]\s+[^-–—|]+$/, "").toLowerCase()
    .replace(/[’']s\b/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ");
  return new Set(t.split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w) && !/^\d{1,2}$/.test(w)));
}

export function sameStory(a, b) {
  const A = a instanceof Set ? a : storyWords(a), B = b instanceof Set ? b : storyWords(b);
  if (A.size < 2 || B.size < 2) return false;
  let shared = 0; for (const w of A) if (B.has(w)) shared++;
  const ratio = shared / Math.min(A.size, B.size);
  return (shared >= 3 && ratio >= 0.5) || (shared >= 2 && ratio >= 0.8);
}

// Keeps the first item of each event (the list's order is its ranking) and files the rest under it as .more.
export function clusterItems(items, taken = []) {
  const kept = [];
  const pool = taken.map(it => ({ it, w: storyWords(it.title) }));
  for (const it of items) {
    const w = storyWords(it.title);
    const hit = pool.find(p => sameStory(p.w, w));
    if (hit) {
      if (hit.it !== it && it.source !== hit.it.source && !(hit.it.more || []).some(m => m.source === it.source))
        hit.it.more = [...(hit.it.more || []), { source: it.source, link: it.link, site: it.site, time: it.time }];
      continue;
    }
    const copy = { ...it, more: [...(it.more || [])] };
    kept.push(copy); pool.push({ it: copy, w });
  }
  return kept;
}
