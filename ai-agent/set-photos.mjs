// Puts hand-picked Wikimedia Commons photos on stories. Actions → AI news batch → Run workflow → "foto":
// {"<article id>": "<Commons file name, with spaces>"}   (at most 50 at a time)
import { openDb, FieldValue } from "./db.mjs";
import { filesByName } from "./images.mjs";

export async function setPhotos(db, picks, stamp = FieldValue, log = console.log) {
  const files = await filesByName([...new Set(Object.values(picks))]);
  let failed = 0;
  for (const [id, name] of Object.entries(picks)) {
    const ref = db.doc(`articles/${id}`), old = (await ref.get()).data();
    if (!old || !files[name]) { failed++; log(`not set: ${id} | ${old ? "no free photo named" : "no such story, photo"} ${name}`); continue; }
    await ref.update({ ...files[name], updatedAt: stamp.serverTimestamp() });
    log(`photo set: ${old.title} | before: ${old.image || "none"} | now: ${name}`);
  }
  return failed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setPhotos(openDb(), JSON.parse(process.env.FOTO)).then((n) => process.exit(n ? 1 : 0), (e) => { console.error("::error::", e.message); process.exit(1); });
}
