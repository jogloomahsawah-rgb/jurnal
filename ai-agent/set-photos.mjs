// Puts hand-picked Wikimedia Commons photos on stories. Actions → AI news batch → Run workflow → "foto":
// {"<article id>": "<Commons file name, with spaces> | <what the photo shows>"}   (at most 50 at a time)
import { openDb, FieldValue } from "./db.mjs";
import { filesByName } from "./images.mjs";

export async function setPhotos(db, picks, stamp = FieldValue, log = console.log) {
  const list = Object.entries(picks).map(([id, v]) => [id, ...v.split("|").map((t) => t.trim())]);
  const files = await filesByName([...new Set(list.map(([, name]) => name))]);
  let failed = 0;
  for (const [id, name, subject = ""] of list) {
    const ref = db.doc(`articles/${id}`), old = (await ref.get()).data();
    if (!old || !files[name]) { failed++; log(`not set: ${id} | ${old ? "no free photo named" : "no such story, photo"} ${name}`); continue; }
    const { image, imageCredit } = files[name];
    await ref.update({ image, imageCredit: { ...imageCredit, subject }, updatedAt: stamp.serverTimestamp() });
    log(`photo set: ${old.title} | before: ${old.image || "none"} | now: ${name}`);
  }
  return failed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setPhotos(openDb(), JSON.parse(process.env.FOTO)).then((n) => process.exit(n ? 1 : 0), (e) => { console.error("::error::", e.message); process.exit(1); });
}
