// Deletes stories older than the number of days set in the admin panel. Runs after each news batch.
import { openDb } from "./db.mjs";
import { readRetention, expired } from "./retention.mjs";

export async function cleanup(db, log = console.log) {
  const { on, days } = readRetention((await db.doc("settings/news").get()).data());
  const snap = await db.collection("articles").select("status", "source", "generatedBy", "createdAt", "publishedAt").get();
  const old = expired(snap.docs.map((d) => ({ id: d.id, ...d.data() })), days);
  if (!on) { log(`Auto-delete is off. ${old.length} of ${snap.size} stories are older than ${days} days.`); return 0; }
  for (let i = 0; i < old.length; i += 400) {
    const b = db.batch();
    old.slice(i, i + 400).forEach((a) => b.delete(db.doc(`articles/${a.id}`)));
    await b.commit();
  }
  log(`Auto-delete: removed ${old.length} of ${snap.size} stories older than ${days} days.`);
  return old.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  cleanup(openDb()).then(() => process.exit(0), (e) => { console.error("cleanup failed:", e.message); process.exit(1); });
}
