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
  "afr.com", "smh.com.au", "theaustralian.com.au", "abc.net.au", "cityam.com", "thetimes.co.uk", "telegraph.co.uk",
  "finance.yahoo.com", "marketscreener.com", "proactiveinvestors.com", "proactiveinvestors.com.au", "proactiveinvestors.co.uk",
  "theinformation.com", "semafor.com", "politico.com", "politico.eu", "dw.com", "france24.com",
  // More business and general news
  "indiatimes.com", "deccanchronicle.com", "tribuneindia.com", "news18.com", "firstpost.com", "wionews.com", "businessworld.in",
  "techcircle.in", "analyticsindiamag.com", "theweek.in", "washingtonpost.com", "latimes.com", "usatoday.com", "npr.org", "cnn.com",
  "foxbusiness.com", "theglobeandmail.com", "euronews.com", "swissinfo.ch", "finews.ch", "handelsblatt.com", "lesechos.fr",
  "investing.com", "morningstar.com", "morningstar.co.uk", "lse.co.uk", "investegate.co.uk", "marketindex.com.au", "nasdaq.com",
  "venturebeat.com", "zdnet.com", "theregister.com", "arstechnica.com", "techinasia.com", "restofworld.org",
  // Trade press: pharma, biotech, CROs and CDMOs
  "fiercepharma.com", "fiercebiotech.com", "fiercehealthcare.com", "biopharmadive.com", "biospace.com", "endpts.com", "statnews.com",
  "contractpharma.com", "outsourcing-pharma.com", "pharmtech.com", "pharmamanufacturing.com", "pharmaceutical-technology.com",
  "europeanpharmaceuticalreview.com", "pharmasource.global", "in-pharmatechnologist.com", "biopharma-reporter.com", "genengnews.com",
  "labiotech.eu", "pharmaphorum.com", "pharmexec.com", "raps.org", "appliedclinicaltrialsonline.com", "clinicaltrialsarena.com",
  "fdanews.com", "pharmavoice.com", "firstwordpharma.com", "citeline.com", "biocentury.com", "pharmaceutical-journal.com",
  "expresspharma.in", "pharmabiz.com", "medicaldialogues.in", "biospectrumindia.com", "biospectrumasia.com", "indianpharmapost.com",
  // Trade press: labs, testing, inspection and certification
  "labmanager.com", "technologynetworks.com", "selectscience.net", "qualitymag.com", "incompliancemag.com", "chemistryworld.com",
  "cen.acs.org", "chemengonline.com", "aerospacetestinginternational.com", "automotivetestingtechnologyinternational.com", "labonline.com.au",
  // Trade press: food safety, environment and mining
  "foodnavigator.com", "foodnavigator-asia.com", "foodnavigator-usa.com", "foodsafetynews.com", "food-safety.com", "fooddive.com",
  "foodbusinessnews.net", "just-food.com", "fnbnews.com", "mining.com", "mining-journal.com", "miningweekly.com", "northernminer.com",
  "miningmagazine.com.au", "australianmining.com.au", "mining-technology.com", "kitco.com",
  // Official sources
  "rbi.org.in", "pib.gov.in", "sebi.gov.in", "nseindia.com", "bseindia.com", "asx.com.au", "londonstockexchange.com", "sec.gov", "federalreserve.gov", "ecb.europa.eu",
  "bankofengland.co.uk", "boj.or.jp", "imf.org", "worldbank.org", "wto.org"
];
// Company announcements: shown, but labelled as press releases.
export const RELEASES = ["prnewswire.com", "businesswire.com", "globenewswire.com", "accessnewswire.com", "einpresswire.com", "stocktitan.net"];

export function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
}
const match = (h, list) => list.some(d => h === d || h.endsWith("." + d));
// own: name words of companies the reader follows; their own sites and blogs count as official.
export function trust(sourceUrl, own = []) {
  const h = host(sourceUrl);
  if (!h) return null;
  if (match(h, TRUSTED)) return "trusted";
  if (/\.(gov|gov\.in|nic\.in|gov\.uk|europa\.eu|int)$/.test(h)) return "trusted";
  if (match(h, RELEASES)) return "release";
  // Official only when the site's own name is the company's ("alsglobal.com"), not when it merely contains it ("alsnewstoday.com").
  const parts = h.split(".");
  const label = /^(co|com|org|net|gov|ac)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2];
  if (label && own.some(w => w.length >= 2 && new RegExp(`^${w}(global|group|limited|ltd|inc|corp|india|co)?$`).test(label))) return "official";
  return null;
}
// "Tata Motors Ltd" -> "tatamotors"; "SGS" -> "sgs"
export const ownWord = name => String(name || "").toLowerCase().replace(/\b(ltd|limited|pvt|private|inc|corp|corporation|india|the|and)\b/g, "").replace(/[^a-z0-9]/g, "");
