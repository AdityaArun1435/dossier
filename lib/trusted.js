// Publishers Dossier will show. Anything else is dropped. Matched on the publisher's domain, subdomains included.
export const TRUSTED = [
  // India business and general news
  "economictimes.indiatimes.com", "livemint.com", "business-standard.com", "moneycontrol.com", "thehindubusinessline.com",
  "financialexpress.com", "thehindu.com", "timesofindia.indiatimes.com", "indianexpress.com", "hindustantimes.com",
  "ndtvprofit.com", "ndtv.com", "cnbctv18.com", "businesstoday.in", "forbesindia.com", "fortuneindia.com", "inc42.com",
  "entrackr.com", "yourstory.com", "the-ken.com", "deccanherald.com", "newindianexpress.com", "indiatoday.in",
  "outlookbusiness.com", "zeebiz.com", "theprint.in", "scroll.in", "medianama.com", "vccircle.com", "bqprime.com",
  // Global
  "reuters.com", "bloomberg.com", "ft.com", "wsj.com", "cnbc.com", "apnews.com", "bbc.com", "bbc.co.uk", "theguardian.com",
  "nytimes.com", "economist.com", "nikkei.com", "scmp.com", "straitstimes.com", "aljazeera.com", "techcrunch.com",
  "theverge.com", "wired.com", "axios.com", "fortune.com", "forbes.com", "businessinsider.com", "marketwatch.com",
  "barrons.com", "thenationalnews.com", "khaleejtimes.com", "gulfnews.com", "arabnews.com", "japantimes.co.jp",
  "theinformation.com", "semafor.com", "politico.com", "politico.eu", "dw.com", "france24.com",
  // Official sources
  "rbi.org.in", "pib.gov.in", "sebi.gov.in", "nseindia.com", "bseindia.com", "federalreserve.gov", "ecb.europa.eu",
  "bankofengland.co.uk", "boj.or.jp", "imf.org", "worldbank.org", "wto.org"
];
// Company announcements: shown, but labelled as press releases.
export const RELEASES = ["prnewswire.com", "businesswire.com", "globenewswire.com"];

export function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
}
const match = (h, list) => list.some(d => h === d || h.endsWith("." + d));
export function trust(sourceUrl) {
  const h = host(sourceUrl);
  if (!h) return null;
  if (match(h, TRUSTED)) return "trusted";
  if (match(h, RELEASES)) return "release";
  return null;
}
