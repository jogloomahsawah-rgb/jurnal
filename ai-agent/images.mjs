// One free photo per story, found through the Wikipedia article of its subject and taken only when Wikimedia
// Commons lists it under a free licence. Press photos from the news sites are never used.
import { plain } from "./feeds.mjs";
const UA = { "user-agent": "GloriamJournal/1.0 (https://jurnal.gloriam.id)", accept: "application/json" };
const FREE = /^(cc0|cc[ -]by([ -]sa)?[ -]\d(\.\d)?|public domain|pd\b)/i;

async function api(host, params) {
  const u = `https://${host}/w/api.php?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
  for (let i = 0; ; i++) {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) });
    const d = r.ok ? await r.json() : null;
    if (d && !d.error) return d;
    const busy = r.status === 429 || /busy|ratelimited/.test(d?.error?.code);
    if (!busy || i === 3) throw new Error(`${host} ${d?.error?.code || `HTTP ${r.status}`}`);
    await new Promise((ok) => setTimeout(ok, 1000 * Math.min(60, (+r.headers.get("retry-after") || 10) + 1))); // Wikimedia says how long
  }
}

export function readFile(page) {
  const i = page?.imageinfo?.[0]; if (!i) return null;
  const m = i.extmetadata || {}, license = plain(m.LicenseShortName?.value);
  if (i.mime !== "image/jpeg" || i.width < 700 || !FREE.test(license)) return null;
  const licenseUrl = /^https?:\/\//.test(m.LicenseUrl?.value || "") ? m.LicenseUrl.value : "";
  const src = String(i.thumburl || i.url).split("?")[0];
  return { image: src, imageCredit: { src, author: (plain(m.Artist?.value) || "Unknown author").slice(0, 90), license, licenseUrl, page: i.descriptionurl } };
}

// a football story about someone born on an island must not get a photo of the island
const VENUE = /stadium|arena|venue|sports|football ground/i;
const INFO = { prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiurlwidth: "960", iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist|DateTimeOriginal" };
const commons = (q) => api("commons.wikimedia.org", { action: "query", ...q, ...INFO });

// the name to look for in file names: "AFC Ajax" -> Ajax, "Newcastle United F.C." -> Newcastle United (Newcastle alone is the city)
const keyword = (title) => (title.match(/\p{L}{3,}( (United|City))?/gu) || []).find((w) => !/^(the|afc|national|football|association|club|stadium|stadion)$/i.test(w)) || title;

/** Free Commons files by name, as { "A.jpg": { image, imageCredit } }. Files that are not free or not a large JPEG are left out. */
export async function filesByName(names) {
  const pages = (await commons({ titles: names.map((n) => `File:${n}`).join("|") })).query?.pages || [];
  return Object.fromEntries(pages.map((p) => [String(p.title).replace(/^File:/, ""), readFile(p)]).filter(([, f]) => f));
}

/** Free photos of one Wikipedia subject, best first: the main photo of the article, then photos named after the subject in its
    Commons category, then photos tagged as showing it (for a person the tagged ones first, a category also holds childhood photos).
    Later steps are only asked when the earlier ones are used up. */
export async function* photosOf(title, kind) {
  const d = await api("en.wikipedia.org", { action: "query", titles: title, redirects: "1", prop: "pageimages|description|pageprops", piprop: "name", pilicense: "free", ppprop: "disambiguation|wikibase_item" });
  const p = d.query?.pages?.[0];
  if (!p || p.missing || p.pageprops?.disambiguation !== undefined) return;
  const found = (page) => { const f = readFile(page); return f && { ...f, subject: p.title, about: p.description || "" }; };
  const main = p.pageimage && found((await commons({ titles: `File:${p.pageimage}` })).query?.pages?.[0]);
  if (main) yield main;
  const id = p.pageprops?.wikibase_item; if (!id) return;
  // at a stadium people also hold concerts and press events: take files named after the place itself, not what happened there
  const own = VENUE.test(p.description) && new RegExp(`^File:\\W*((stadion|stadium|estadio|estádio|stadio|stade|inside|interior|aerial)\\b|${keyword(p.title)})`, "i");
  // the category of a men's team or a club also holds its women's and basketball matches
  const not = " -concert" + (/wom[ae]n/i.test(p.title + p.description) ? "" : " -women -basketball -baloncesto");
  async function* search(by) {
    const r = await commons({ generator: "search", gsrnamespace: "6", gsrlimit: "20", gsrsearch: `${by}${not} filemime:image/jpeg` });
    for (const x of (r.query?.pages || []).sort((a, b) => a.index - b.index)) {
      if (own && !own.test(x.title)) continue;
      const year = plain(x.imageinfo?.[0]?.extmetadata?.DateTimeOriginal?.value).match(/\b(1[89]|20)\d\d\b/)?.[0];
      const f = !(year < 2005) && x.imageinfo?.[0]?.width >= 960 && found(x); // no archive photos or small files next to today's news
      if (f) yield f;
    }
  }
  const tagged = `haswbstatement:P180=${id}`;
  if (kind === "person") yield* search(tagged);
  const claim = await api("www.wikidata.org", { action: "wbgetclaims", entity: id, property: "P373" });
  const cat = claim.claims?.P373?.[0]?.mainsnak?.datavalue?.value;
  if (cat) yield* search(`deepcat:"${cat}" intitle:"${keyword(p.title)}"`);
  if (kind !== "person") yield* search(tagged);
}

const PERSON_OK = { football: /football|soccer|coach|manager|referee|player|sport/i, culture: /./, indonesia: /indonesia|politic|president|minister|business|econom|general|governor/i };
const TEAM = /team|club/i; // a federation has portraits of its officials, not match photos
// no faces next to a story about a crime or a death
const GRIM = /pembunuhan|dibunuh|penganiayaan|pemerkosaan|perkosa|pelecehan|pencabulan|kekerasan seksual|bunuh diri|meninggal|tewas|jenazah|murder|killed|died|suicide|rape/i;
export async function findPhoto(art, slot, used, log = console.log) {
  const text = `${art.title} ${art.summary} ${art.content}`.toLowerCase();
  const wanted = art.photos.filter((s) => s?.title).map((s) => ({ title: String(s.title).slice(0, 120), kind: s.kind }));
  const grim = GRIM.test(text);
  const shift = used.size % Math.max(1, slot.photos.length);
  const spare = [...slot.photos.slice(shift), ...slot.photos.slice(0, shift)].map((title) => ({ title, kind: "spare" }));
  // second round: when every photo of every subject ran in the last days, a repeat beats an empty cover
  for (const repeat of [false, true]) for (const s of [...wanted, ...spare]) {
    if (grim && s.kind !== "place" && s.kind !== "spare") continue;
    // a person must be named in the story itself, so a namesake never ends up as its photo
    if (s.kind === "person" && !text.includes(s.title.replace(/\s*\(.*\)$/, "").split(" ").pop().toLowerCase())) continue;
    try {
      for await (const f of photosOf(s.title, s.kind)) {
        if (s.kind === "person" && !(PERSON_OK[slot.category] || /./).test(f.about)) break;
        if (s.kind === "team" && !TEAM.test(f.about)) break;
        if (s.kind === "place" && slot.category !== "indonesia" && !VENUE.test(f.about)) break;
        if (used.has(f.image) && !repeat) continue;
        used.add(f.image);
        return { image: f.image, imageCredit: { ...f.imageCredit, subject: f.subject } };
      }
    } catch (e) { log("  photo:", s.title, e.message); }
  }
  return { image: "" };
}
