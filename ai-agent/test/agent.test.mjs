import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { parseFeed, pick, SLOTS, FEEDS, plain, robotsAllow, pageText } from "../feeds.mjs";
import { unsupportedFigures, writeBrief, resetModels, MODELS } from "../writer.mjs";
import { readFile, findPhoto } from "../images.mjs";
import { readRetention, expired, KEEP_NEWEST } from "../retention.mjs";
import { cleanup } from "../cleanup.mjs";
import { run, saveUsage } from "../generate.mjs";
import { setPhotos } from "../set-photos.mjs";

const NOW = new Date("2026-12-28T04:00:00Z"), DAY = 86400e3;
const stamp = { serverTimestamp: () => NOW }, since = { fromDate: (d) => d };
const item = (t, link, d, date = "Mon, 28 Dec 2026 01:00:00 +0700") => `<item><title><![CDATA[${t}]]></title><link>${link}</link><description><![CDATA[<img src="x"/>${d}]]></description><pubDate>${date}</pubDate></item>`;
const rss = (...i) => `<?xml version="1.0"?><rss><channel><title>Feed</title>${i.join("")}</channel></rss>`;

/* ---------- tiny Firestore stand-in ---------- */
function fakeDb(docs = {}) {
  const db = {
    docs, commits: [],
    doc: (p) => ({ path: p, get: async () => ({ data: () => docs[p] }), set: async (v) => { docs[p] = v; }, update: async (v) => { Object.assign(docs[p], v); } }),
    batch: () => { const d = []; return { delete: (r) => d.push(r.path), commit: async () => { db.commits.push(d.length); d.forEach((p) => delete docs[p]); } }; },
    collection: (c) => {
      const all = (f = () => true) => { const l = Object.entries(docs).filter(([k, v]) => k.startsWith(c + "/") && f(v)).map(([k, v]) => ({ id: k.split("/")[1], data: () => v })); return { docs: l, size: l.length }; };
      return { add: async (v) => { docs[`${c}/n${Object.keys(docs).length}`] = v; }, where: (k, _, v) => ({ get: async () => all((a) => a[k] >= v) }), select: () => ({ get: async () => all() }) };
    },
  };
  return db;
}

/* ---------- fetch stand-in ---------- */
const realFetch = globalThis.fetch; let calls, reply;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const art = (o = {}) => ({ skip: false, title: "Chelsea menang 3-1", summary: "Chelsea mengalahkan Coventry.", content: "## Apa yang terjadi\n\nChelsea menang 3-1, kata CNN. Joao Pedro mencetak gol.", items: [1], photos: [{ title: "João Pedro", kind: "person" }, { title: "Stamford Bridge (stadium)", kind: "place" }], ...o });
const gem = (o) => json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking", thought: true }, { text: JSON.stringify(o) }] } }] });
const info = (o = {}) => ({ query: { pages: [{ imageinfo: [{ mime: "image/jpeg", width: 3000, thumburl: o.url || "https://upload.wikimedia.org/a.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:A.jpg", extmetadata: { LicenseShortName: { value: o.lic || "CC BY-SA 4.0" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0" }, Artist: { value: '<a href="//x">Jane &amp; Co</a>' } }, ...o.raw }] }] } });
beforeEach(() => {
  resetModels(); calls = []; reply = {};
  globalThis.fetch = async (u, o = {}) => {
    u = String(u); calls.push(u);
    if (u.includes("generativelanguage")) return reply.gemini(u, o);
    if (u.includes("en.wikipedia.org")) return json(reply.wiki ? reply.wiki(new URL(u).searchParams.get("titles")) : { query: { pages: [{ missing: true }] } });
    if (u.includes("commons.wikimedia.org")) return json(reply.commons ? reply.commons(new URL(u).searchParams.get("titles")) : info());
    if (reply.page && u.endsWith("/robots.txt")) return new Response(reply.robots || "");
    if (reply.page && u.startsWith("https://page.id/")) return new Response(reply.page, { headers: { "content-type": "text/html" } });
    const name = Object.keys(FEEDS).find((k) => FEEDS[k] === u);
    return reply.feed?.[name] ? new Response(reply.feed[name]) : new Response("no", { status: 503 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

test("feeds: RSS and Atom, double-escaped HTML, bad entries dropped", () => {
  const a = parseFeed(rss(item("A &amp; B", "https://x.id/1", "Halo &lt;b&gt;dunia&lt;/b&gt;"), "<item><title>no link</title></item>"), "x");
  assert.equal(a.length, 1); assert.equal(a[0].title, "A & B"); assert.equal(a[0].text, "Halo dunia");
  const b = parseFeed(`<feed><entry><title>T</title><link rel="alternate" href="https://y.id/2"/><updated>2026-12-28T00:00:00Z</updated><summary>S</summary></entry></feed>`);
  assert.equal(b[0].link, "https://y.id/2");
  assert.equal(plain("&#8217;&bogus;"), "’&bogus;");
});

test("pick: old, used and off-topic items are left out; politics never reaches the non-politics slot", () => {
  const mk = (title, link, h) => ({ title, text: "", link, date: new Date(+NOW - h * 3600e3) });
  const pl = SLOTS[3], got = pick(pl, { bbc: [mk("Arsenal win", "u1", 2), mk("Arsenal old", "u2", 90), mk("Chelsea used", "u3", 1), mk("Tennis", "u4", 1)] }, new Set(["u3"]), +NOW);
  assert.deepEqual(got.map((i) => i.link), ["u1"]);
  const f = { cnnNasional: [mk("Menteri dan DPR bahas RUU", "p", 1), mk("Gempa di Cianjur", "g", 1)] };
  assert.deepEqual(pick(SLOTS[8], f, new Set(), +NOW).map((i) => i.link), ["g"]);
  assert.deepEqual(pick(SLOTS[9], f, new Set(), +NOW).map((i) => i.link), ["p"]);
});

test("figures that are not in the source are caught", () => {
  const it = [{ title: "Chelsea 3–1", text: "Biaya 50,5 juta pada 27/12", date: "2026-12-27T10:00:00Z" }];
  assert.deepEqual(unsupportedFigures("Menang 1-3 pada 27 Desember 2026, biaya 50.5 juta, 2 gol", it, NOW), []);
  assert.deepEqual(unsupportedFigures("1 Januari 2027", it, NOW), []);
  assert.deepEqual(unsupportedFigures("Skor 4-2, umur 24", it, NOW), ["2 4", "24"]);
});

test("photos: only free JPEGs, credited; a namesake is refused; fallback is used", async () => {
  assert.equal(readFile(info({ lic: "Fair use" }).query.pages[0]), null);
  assert.equal(readFile(info({ lic: "CC BY-NC 2.0" }).query.pages[0]), null);
  assert.equal(readFile(info({ raw: { mime: "image/png" } }).query.pages[0]), null);
  const ok = readFile(info().query.pages[0]); assert.equal(ok.imageCredit.author, "Jane & Co");
  reply.wiki = (t) => ({ query: { pages: [{ title: t, description: t === "João Pedro" ? "Brazilian politician" : "Stadium", pageimage: t }] } });
  reply.commons = (t) => info({ url: "https://upload.wikimedia.org/" + encodeURIComponent(t) });
  const used = new Set(), a = art({ content: "João Pedro mencetak gol." });
  const p = await findPhoto(a, SLOTS[3], used, () => {});
  assert.match(p.image, /Stamford/); assert.equal(p.imageCredit.src, p.image);
  const q = await findPhoto(a, SLOTS[3], used, () => {});
  assert.ok(q.image && q.image !== p.image, "the same photo is not used twice in a row");
});

test("photos: no island for a player's birthplace, no face next to a crime story", async () => {
  reply.wiki = (t) => ({ query: { pages: [{ title: t, description: t === "Lombok" ? "Island in Indonesia" : t.includes("Pedro") ? "Football player" : "Football stadium", pageimage: t }] } });
  reply.commons = (t) => info({ url: "https://upload.wikimedia.org/" + encodeURIComponent(t) });
  const seen = (r) => r.imageCredit?.subject;
  assert.notEqual(seen(await findPhoto(art({ photos: [{ title: "Lombok", kind: "place" }] }), SLOTS[3], new Set(), () => {})), "Lombok");
  const ph = [{ title: "João Pedro", kind: "person" }];
  assert.equal(seen(await findPhoto(art({ content: "João Pedro datang.", photos: ph }), SLOTS[3], new Set(), () => {})), "João Pedro");
  assert.notEqual(seen(await findPhoto(art({ content: "João Pedro datang ke sidang pembunuhan.", photos: ph }), SLOTS[3], new Set(), () => {})), "João Pedro");
});

test("photos: a popular team has more than one; repeats only when all are taken; no archive photos, no federation portraits", async () => {
  const base = globalThis.fetch, file = (n, i, year = "2024-05-01") => ({ index: i, ...info({ url: `https://upload.wikimedia.org/${n}.jpg` }).query.pages[0], n, year });
  globalThis.fetch = async (u, o) => {
    const q = new URL(u).searchParams;
    if (String(u).includes("www.wikidata.org")) return json({ claims: { P373: [{ mainsnak: { datavalue: { value: "Indonesia football" } } }] } });
    if (q.get("generator") !== "search") return base(u, o);
    calls.push(q.get("gsrsearch"));
    const pages = q.get("gsrsearch").startsWith("deepcat") ? [file("B", 2), file("A", 1), file("Old", 3, "1951")] : [];
    pages.forEach((p) => { p.imageinfo[0].extmetadata.DateTimeOriginal = { value: p.year }; });
    return json({ query: { pages } });
  };
  reply.wiki = (t) => ({ query: { pages: [{ title: t, description: t.includes("Association") ? "Football governing body" : "Men's football team", pageimage: "Main.jpg", pageprops: { wikibase_item: "Q1" } }] } });
  reply.commons = () => info({ url: "https://upload.wikimedia.org/Main.jpg" });
  const slot = { category: "football", photos: [] }, used = new Set(), names = [];
  const a = art({ photos: [{ title: "Football Association of Indonesia", kind: "team" }, { title: "Indonesia national football team", kind: "team" }] });
  for (let i = 0; i < 4; i++) { const p = await findPhoto(a, slot, used, () => {}); names.push(p.image.split("/").pop()); assert.equal(p.imageCredit.subject, "Indonesia national football team"); }
  assert.deepEqual(names, ["Main.jpg", "A.jpg", "B.jpg", "Main.jpg"]);
  assert.ok(calls.includes('deepcat:"Indonesia football" intitle:"Indonesia" -concert -women -basketball -baloncesto filemime:image/jpeg'));
});

test("photos: no free photo leaves the drawn cover", async () => {
  assert.deepEqual(await findPhoto(art(), SLOTS[3], new Set(), () => {}), { image: "" });
});

test("photos: a stadium gets photos of itself, not of a show that was held there", async () => {
  const base = globalThis.fetch, file = (t, index) => ({ title: `File:${t}.jpg`, index, ...info({ url: `https://upload.wikimedia.org/${t}.jpg` }).query.pages[0] });
  globalThis.fetch = async (u, o) => (new URL(u).searchParams.get("generator") === "search"
    ? json({ query: { pages: [file("BTS performing at MetLife Stadium", 1), file("Stadion MetLife", 3), file("MetLife Stadium 2026", 2)] } }) : String(u).includes("wikidata") ? json({}) : base(u, o));
  reply.wiki = (t) => ({ query: { pages: [{ title: t, description: "Stadium in New Jersey", pageprops: { wikibase_item: "Q2" } }] } });
  const slot = { category: "football", photos: ["MetLife Stadium"] }, used = new Set(), got = [];
  for (let i = 0; i < 2; i++) got.push((await findPhoto(art({ photos: [] }), slot, used, () => {})).image.split("/").pop());
  assert.deepEqual(got, ["MetLife Stadium 2026.jpg", "Stadion MetLife.jpg"]);
});

test("photos: waits when Wikimedia is busy, and a refusal never counts as 'no photo found'", async () => {
  const base = globalThis.fetch; let n = 0;
  globalThis.fetch = async (u, o) => (String(u).includes("wikipedia") && ++n < 3 ? new Response(n === 1 ? "slow down" : '{"error":{"code":"cirrussearch-too-busy-error"}}', { status: n === 1 ? 429 : 200, headers: { "retry-after": "0.01" } }) : base(u, o));
  reply.wiki = (t) => ({ query: { pages: [{ title: t, description: "Football stadium", pageimage: "S.jpg" }] } });
  assert.ok((await findPhoto(art({ photos: [] }), SLOTS[3], new Set(), () => {})).image); assert.equal(n, 3);
  const log = []; globalThis.fetch = async () => json({ error: { code: "internal_api_error" } });
  await findPhoto(art({ photos: [] }), { category: "football", photos: ["Anfield"] }, new Set(), (...a) => log.push(a.join(" ")));
  assert.match(log[0], /Anfield.*internal_api_error/);
});

test("hand-picked photos: only free files, on stories that exist; the text stays", async () => {
  const page = (n, lic) => ({ title: `File:${n}`, ...info({ url: `https://upload.wikimedia.org/${n}`, lic }).query.pages[0] });
  reply.commons = (t) => { assert.equal(t, "File:A b.jpg|File:Press.jpg"); return { query: { pages: [page("A b.jpg"), page("Press.jpg", "Fair use")] } }; };
  const db = fakeDb({ "articles/x": { title: "T", image: "" }, "articles/y": { title: "U", image: "old" } });
  assert.equal(await setPhotos(db, { x: "A b.jpg | Anfield", y: "Press.jpg", gone: "A b.jpg" }, stamp, () => {}), 2);
  const a = db.docs["articles/x"]; assert.equal(a.title, "T"); assert.match(a.image, /A b/); assert.equal(a.imageCredit.src, a.image); assert.equal(a.imageCredit.subject, "Anfield");
  assert.equal(db.docs["articles/y"].image, "old"); assert.equal(db.docs["articles/gone"], undefined);
});

const feedOK = { cnnSport: rss(item("Chelsea menang 3-1 atas Coventry", "https://cnn.id/1", "Joao Pedro hattrick.")) };

test("run: saves a published story with source, photo and credit", async () => {
  reply.feed = feedOK; reply.gemini = () => gem(art());
  reply.wiki = (t) => ({ query: { pages: [{ title: t, description: "Football stadium", pageimage: "S.jpg" }] } });
  const db = fakeDb(), r = await run(db, { key: "k", pause: 0, wait: async () => {}, now: NOW, stamp, since });
  assert.deepEqual([r.made, r.failed, r.ok], [1, 0, true]);
  const a = Object.values(db.docs)[0];
  assert.equal(a.status, "published"); assert.deepEqual(a.sources, ["https://cnn.id/1"]); assert.ok(a.image); assert.equal(a.imageCredit.license, "CC BY-SA 4.0");
  assert.equal(calls.filter((c) => c.includes("generativelanguage")).length, 1, "one item is used by one slot only");
  assert.ok(!calls.some((c) => c.includes("key=")), "the key is never part of an address");
});

test("run: invented figures go to draft", async () => {
  reply.feed = feedOK; reply.gemini = () => gem(art({ content: "Di depan 45.812 penonton." }));
  const db = fakeDb(); await run(db, { key: "k", pause: 0, now: NOW, stamp, since });
  assert.equal(Object.values(db.docs)[0].status, "draft");
});

test("run: quota refused by every model ends red, with Google's own words, and asks no more", async () => {
  reply.feed = { cnnSport: rss(item("Chelsea menang, transfer Timnas Persib La Liga Liga Champions FIFA", "https://cnn.id/1", "x")) };
  reply.gemini = () => json({ error: { status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota\nlimit: 0", details: [{ quotaId: "GenerateRequestsPerDay" }] } }, 429);
  const r = await run(fakeDb(), { key: "k", pause: 0, wait: async () => {}, now: NOW, stamp, since });
  assert.equal(r.ok, false); assert.match(r.why, /exceeded your current quota/); assert.equal(calls.filter((c) => c.includes("generativelanguage")).length, MODELS.length);
});

test("run: first model refused, the next one writes", async () => {
  reply.feed = feedOK; reply.gemini = (u) => (u.includes(MODELS[0]) ? json({ error: { message: "not found" } }, 404) : gem(art()));
  const db = fakeDb(), r = await run(db, { key: "k", pause: 0, now: NOW, stamp, since });
  assert.equal(r.made, 1); assert.equal(Object.values(db.docs)[0].model, MODELS[1]);
});

test("run: all feeds down ends red; paused agent stays green; nothing new stays green", async () => {
  reply.gemini = () => gem({ skip: true });
  assert.equal((await run(fakeDb(), { key: "k", pause: 0, now: NOW, stamp, since })).ok, false);
  assert.notEqual((await run(fakeDb({ "settings/news": { agentEnabled: false } }), { key: "k", now: NOW, stamp, since })).ok, false);
  reply.feed = feedOK;
  assert.equal((await run(fakeDb(), { key: "k", pause: 0, now: NOW, stamp, since })).ok, true);
});

test("pages: robots.txt is followed, menus and scripts are dropped", async () => {
  const r = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /search\nDisallow: /*.pdf$\nAllow: /search/ok";
  assert.equal(robotsAllow(r, "/bola/1"), true); assert.equal(robotsAllow(r, "/search?q=1"), false);
  assert.equal(robotsAllow(r, "/search/ok"), true); assert.equal(robotsAllow(r, "/a.pdf"), false); assert.equal(robotsAllow("User-agent: a\nUser-agent: *\nDisallow: /", "/x"), false);
  const long = "Persib Bandung ditahan imbang PSIM di Stadion GBLA pada Minggu malam.";
  assert.equal(pageText(`<nav><p>${long} menu</p></nav><p>pendek</p><p class="a">${long}</p><p>${long}</p><script>"<p>${long}x</p>"</script>`), long);
  reply.feed = { cnnSport: feedOK.cnnSport.replace("cnn.id", "page.id") }; reply.page = `<p>Laga ditonton 45.812 orang di stadion, kata panitia pertandingan itu.</p>`;
  reply.gemini = () => gem(art({ content: "Laga itu disaksikan 45.812 penonton." }));
  let db = fakeDb(); await run(db, { key: "k", pause: 0, now: NOW, stamp, since });
  assert.equal(Object.values(db.docs)[0].status, "published", "figures from the page count as sourced");
});

test("run: a broken reply from one model goes to the next; a test run saves nothing", async () => {
  reply.feed = feedOK; reply.gemini = (u) => (u.includes(MODELS[0]) ? gem({ skip: false }) : gem(art()));
  let db = fakeDb(), r = await run(db, { key: "k", pause: 0, now: NOW, stamp, since });
  assert.equal(r.made, 1); assert.equal(Object.values(db.docs)[0].model, MODELS[1]);
  db = fakeDb(); r = await run(db, { key: "k", pause: 0, now: NOW, stamp, since, dry: true });
  assert.equal(r.made, 1); assert.equal(Object.values(db.docs).length, 0);
});

test("usage: Gemini requests are counted per Pacific day, a test run and a broken database change nothing", async () => {
  reply.feed = feedOK; reply.gemini = (u) => (u.includes(MODELS[0]) ? json({ error: { message: "not found" } }, 404) : gem(art()));
  const db = fakeDb({ "settings/aiUsage": { day: "2026-12-27", n: 5, failed: 1 } }), go = (o) => { resetModels(); reply.feed = feedOK; return run(o.db || db, { key: "k", pause: 0, now: NOW, stamp, since, ...o }); };
  await go({}); const u = db.docs["settings/aiUsage"];
  assert.deepEqual([u.day, u.n, u.failed], ["2026-12-27", 7, 2], "11:00 WIB is still the 27th in California");
  const fresh = fakeDb({ "settings/aiUsage": { day: "2026-12-01", n: 99, failed: 9 } }); await go({ db: fresh }); assert.equal(fresh.docs["settings/aiUsage"].n, 2);
  const test = fakeDb(); await go({ db: test, dry: true }); assert.deepEqual(test.docs, {});
  await saveUsage({ doc: () => { throw new Error("down"); } }, NOW);
});

test("writer: cut-off reply is reported as such", async () => {
  reply.gemini = () => json({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: '{"title":"a' }] } }] });
  await assert.rejects(writeBrief(SLOTS[3], [{ title: "a", text: "", link: "l", date: NOW, source: "s" }], [], { key: "k", lang: "Indonesian", now: NOW }), /MAX_TOKENS/);
});

test("retention: off by default, odd numbers fall back to 30", () => {
  assert.deepEqual(readRetention(undefined), { on: false, days: 30 });
  assert.deepEqual(readRetention({ autoDelete: true, retentionDays: 45 }), { on: true, days: 45 });
  for (const d of [0, 1, -5, 6.5, 9999, "abc", null]) assert.equal(readRetention({ autoDelete: true, retentionDays: d }).days, 30);
});

const old = (id, days, o = {}) => ({ id, status: "published", source: "ai", generatedBy: "AI", createdAt: new Date(+NOW - days * DAY), publishedAt: new Date(+NOW - days * DAY), ...o });
test("retention: owner's own stories, late-published ones and the newest 12 are kept", () => {
  const list = [...Array.from({ length: 12 }, (_, i) => old("new" + i, 1)), old("a", 31), old("b", 29), old("own", 90, { source: "admin", generatedBy: "Admin" }), old("draft", 40, { status: "draft", publishedAt: null }), old("late", 50, { publishedAt: new Date(+NOW - DAY) }), old("nodate", 0, { createdAt: null, publishedAt: null })];
  assert.deepEqual(expired(list, 30, +NOW).map((a) => a.id).sort(), ["a", "draft"]);
  assert.equal(expired(Array.from({ length: 20 }, (_, i) => old("o" + i, 60 + i)), 30, +NOW).length, 20 - KEEP_NEWEST);
});

test("cleanup: deletes nothing while off; deletes in batches when on; leaves discussion posts", async () => {
  const mk = () => Object.fromEntries([["posts/p", { createdAt: 0 }], ...Array.from({ length: 900 }, (_, i) => [`articles/${i}`, old(i, 100 + i / 100)])]);
  const off = fakeDb(mk()); assert.equal(await cleanup(off, () => {}), 0); assert.equal(Object.keys(off.docs).length, 901);
  const on = fakeDb({ ...mk(), "settings/news": { autoDelete: true, retentionDays: 30 } });
  assert.equal(await cleanup(on, () => {}), 900 - KEEP_NEWEST); assert.deepEqual(on.commits, [400, 400, 88]); assert.ok(on.docs["posts/p"]);
});
