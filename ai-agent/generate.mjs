// Read feeds → write → find a photo → save to Firestore. Runs on GitHub Actions at 06:00 and 15:00 WIB.
// Needs env: GEMINI_API_KEY, FIREBASE_SERVICE_ACCOUNT (JSON). Optional: GEMINI_MODEL (comma-separated), ARTICLE_LANG.
import { openDb, FieldValue, Timestamp } from "./db.mjs";
import { SLOTS, loadFeeds, pick, enrich } from "./feeds.mjs";
import { writeBrief, GeminiError, calls } from "./writer.mjs";
import { findPhoto } from "./images.mjs";

const tz = { timeZone: "Asia/Jakarta" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Adds this run's Gemini requests to settings/aiUsage (read by the quota page in admin). Days follow Google's reset, midnight Pacific. Never breaks a batch. */
export async function saveUsage(db, now = new Date()) {
  if (!calls.n) return;
  try {
    const day = now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }), ref = db.doc("settings/aiUsage"), old = (await ref.get()).data() || {}, same = old.day === day;
    await ref.set({ day, n: (same ? old.n || 0 : 0) + calls.n, failed: (same ? old.failed || 0 : 0) + calls.failed, at: +now });
    calls.n = calls.failed = 0;
  } catch (e) { console.error("usage not saved:", e.message); }
}

export async function run(db, { key, lang = "Indonesian", pause = 5000, wait, now = new Date(), stamp = FieldValue, since = Timestamp, dry = false } = {}) {
  const cfg = (await db.doc("settings/news").get()).data() || {};
  if (cfg.agentEnabled === false) { console.log("Agent paused in admin settings."); return { made: 0, failed: 0 }; }
  const auto = { football: true, culture: true, world: false, indonesia: false, politics: false, ...(cfg.autoPublish || {}) };
  const batchId = `${now.toLocaleDateString("en-CA", tz)}-${now.toLocaleTimeString("en-GB", { ...tz, hour: "2-digit", hour12: false }).slice(0, 2)}`;

  // the last four days: do not reuse a source or a photo, and do not repeat a headline
  const rs = await db.collection("articles").where("createdAt", ">=", since.fromDate(new Date(+now - 96 * 3600e3))).get();
  const recentByCat = {}, usedLinks = new Set(), usedPhotos = new Set();
  rs.docs.map((d) => d.data()).forEach((a) => {
    (recentByCat[a.category] ||= []).unshift(a.title);
    (a.sources || []).forEach((u) => usedLinks.add(u));
    if (a.image) usedPhotos.add(a.image);
  });

  const feeds = await loadFeeds([...new Set(SLOTS.flatMap((s) => s.feeds))]);
  let made = 0, failed = 0, why = "";
  for (const slot of SLOTS) {
    const items = pick(slot, feeds, usedLinks, +now);
    if (!items.length) { console.log("no fresh items:", slot.topic); continue; }
    try {
      await enrich(items);
      const art = await writeBrief(slot, items, (recentByCat[slot.category] || []).slice(0, 30), { key, lang, now, wait });
      if (!art) { console.log("skip:", slot.topic); continue; }
      const photo = await findPhoto(art, slot, usedPhotos);
      if (art.doubts.length) console.log("  kept as draft, figures not in the sources:", art.doubts.join(", "));
      const publish = auto[slot.policy] === true && !art.doubts.length;
      const doc = {
        title: art.title.slice(0, 160), category: slot.category, summary: art.summary.slice(0, 300), content: art.content,
        ...photo, sources: art.sources, status: publish ? "published" : "draft", source: "ai", generatedBy: "AI", model: art.model,
        author: "FvcktheRules AI", reviewed: false, topic: slot.policy, batchId,
        createdAt: stamp.serverTimestamp(), updatedAt: stamp.serverTimestamp(), publishedAt: publish ? stamp.serverTimestamp() : null,
      };
      if (dry) console.log(JSON.stringify({ title: doc.title, summary: doc.summary, content: doc.content, sources: doc.sources, image: doc.image, credit: doc.imageCredit, model: doc.model }, null, 1));
      else await db.collection("articles").add(doc);
      art.sources.forEach((u) => usedLinks.add(u));
      (recentByCat[slot.category] ||= []).unshift(art.title);
      made++; console.log(dry ? "test only, not saved:" : publish ? "published:" : "draft:", art.title, photo.image ? "[photo]" : "[no photo]");
    } catch (e) {
      const spent = e instanceof GeminiError && /no model available/.test(e.message);
      failed++; if (!spent || !why) why = e.message; // keep Google's own words for the final error
      console.error("failed:", slot.topic, "|", e.message);
      if (spent) break; // every model refused, stop asking
    }
    await sleep(pause);
  }
  if (!dry) await saveUsage(db, now);
  console.log(`Batch ${batchId}: ${made} articles saved, ${failed} failed.`);
  const empty = Object.values(feeds).every((f) => !f.length);
  if (empty) why = "every news feed is unreachable";
  return { made, failed, ok: !empty && (made > 0 || failed === 0), why };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.env.GEMINI_API_KEY) { console.error("Missing GEMINI_API_KEY"); process.exit(1); }
  run(openDb(), { key: process.env.GEMINI_API_KEY, lang: process.env.ARTICLE_LANG, dry: process.env.DRY_RUN === "true" }).then((r) => {
    // a batch that saved nothing must show as failed, so GitHub sends a mail about it
    if (r.ok === false) { console.error(`::error::No article was saved. ${r.why}`); process.exit(1); }
    process.exit(0);
  }, (e) => { console.error("::error::", e.message); process.exit(1); });
}
