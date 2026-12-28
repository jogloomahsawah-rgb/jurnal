// One free photo per story: the main photo of a Wikipedia article, taken only when Wikimedia Commons
// lists it under a free licence. Press photos from the news sites are never used.
import { plain } from "./feeds.mjs";
const UA = { "user-agent": "FvcktheRulesJournal/1.0 (https://jurnal-fucktherules.my.id)", accept: "application/json" };
const FREE = /^(cc0|cc[ -]by([ -]sa)?[ -]\d(\.\d)?|public domain|pd\b)/i;

async function api(host, params) {
  const u = `https://${host}/w/api.php?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${host} HTTP ${r.status}`);
  return r.json();
}

export function readFile(page) {
  const i = page?.imageinfo?.[0]; if (!i) return null;
  const m = i.extmetadata || {}, license = plain(m.LicenseShortName?.value);
  if (i.mime !== "image/jpeg" || i.width < 700 || !FREE.test(license)) return null;
  const licenseUrl = /^https?:\/\//.test(m.LicenseUrl?.value || "") ? m.LicenseUrl.value : "";
  const src = String(i.thumburl || i.url).split("?")[0];
  return { image: src, imageCredit: { src, author: (plain(m.Artist?.value) || "Unknown author").slice(0, 90), license, licenseUrl, page: i.descriptionurl } };
}

/** Free main photo of one Wikipedia article, or null. */
export async function photoOf(title) {
  const d = await api("en.wikipedia.org", { action: "query", titles: title, redirects: "1", prop: "pageimages|description|pageprops", piprop: "name", pilicense: "free", ppprop: "disambiguation" });
  const p = d.query?.pages?.[0];
  if (!p?.pageimage || p.pageprops?.disambiguation !== undefined) return null;
  const c = await api("commons.wikimedia.org", { action: "query", titles: `File:${p.pageimage}`, prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiurlwidth: "960", iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist" });
  const f = readFile(c.query?.pages?.[0]);
  return f && { ...f, subject: p.title, about: p.description || "" };
}

const PERSON_OK = { football: /football|soccer|coach|manager|referee|player|sport/i, culture: /./, indonesia: /indonesia|politic|president|minister|business|econom|general|governor/i };
// a football story about someone born on an island must not get a photo of the island
const VENUE = /stadium|arena|venue|sports|football ground/i;
// no faces next to a story about a crime or a death
const GRIM = /pembunuhan|dibunuh|penganiayaan|pemerkosaan|perkosa|pelecehan|pencabulan|kekerasan seksual|bunuh diri|meninggal|tewas|jenazah|murder|killed|died|suicide|rape/i;
export async function findPhoto(art, slot, used, log = console.log) {
  const text = `${art.title} ${art.summary} ${art.content}`.toLowerCase();
  const wanted = art.photos.filter((s) => s?.title).map((s) => ({ title: String(s.title).slice(0, 120), kind: s.kind }));
  const grim = GRIM.test(text);
  const shift = used.size % Math.max(1, slot.photos.length);
  const spare = [...slot.photos.slice(shift), ...slot.photos.slice(0, shift)].map((title) => ({ title, kind: "spare" }));
  for (const s of [...wanted, ...spare]) {
    if (grim && s.kind !== "place" && s.kind !== "spare") continue;
    try {
      // a person must be named in the story itself, so a namesake never ends up as its photo
      if (s.kind === "person" && !text.includes(s.title.replace(/\s*\(.*\)$/, "").split(" ").pop().toLowerCase())) continue;
      const f = await photoOf(s.title);
      if (!f || used.has(f.image)) continue;
      if (s.kind === "person" && !(PERSON_OK[slot.category] || /./).test(f.about)) continue;
      if (s.kind === "place" && slot.category !== "indonesia" && !VENUE.test(f.about)) continue;
      used.add(f.image);
      return { image: f.image, imageCredit: { ...f.imageCredit, subject: f.subject } };
    } catch (e) { log("  photo:", s.title, e.message); }
  }
  return { image: "" };
}
