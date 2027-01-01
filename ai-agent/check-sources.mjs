// Reads the real feeds and a few real photos and prints what it found. No keys, writes nothing.
import { SLOTS, FEEDS, loadFeeds, pick, enrich } from "./feeds.mjs";
import { photosOf } from "./images.mjs";
const feeds = await loadFeeds(Object.keys(FEEDS));
for (const [n, f] of Object.entries(feeds)) {
  const newest = f.length ? new Date(Math.max(...f.map((i) => +i.date))).toISOString() : "-";
  console.log(`${f.length ? "OK  " : "DOWN"} ${n}: ${f.length} items, newest ${newest}, avg text ${f.length ? Math.round(f.reduce((a, i) => a + i.text.length, 0) / f.length) : 0}`);
}
let thin = 0;
for (const n of Object.keys(feeds)) { const [i] = await enrich(feeds[n].slice(0, 1).map((x) => ({ ...x }))); if (i) console.log(`TEXT ${n}: ${i.full ? "page" : "feed only"} ${i.text.length} | ${i.text.slice(0, 160)}`); }
for (const s of SLOTS) { const p = pick(s, feeds, new Set()); if (!p.length) thin++; console.log(`${p.length} items | ${s.topic}${p[0] ? ` | ${p[0].title}` : ""}`); }
// the subjects of popular stories must have several photos, else their stories end up without one
for (const t of new Set([...SLOTS.flatMap((s) => s.photos), "Indonesia national football team", "Persib Bandung", "Persebaya Surabaya", "Real Madrid CF", "Endrick (footballer, born 2006)", "Bojan Hodak", "Maarten Paes", "Prabowo Subianto"])) {
  const got = [];
  try { for await (const f of photosOf(t, /born|Hodak|Paes|Prabowo/.test(t) && "person")) if (!got.includes(f.image) && got.push(f.image) === 4) break; } catch (e) { console.log(`error ${t}: ${e.message}`); }
  console.log(`PHOTO ${t} | ${got.length} | ${got.join(" ")}`);
}
if (thin > SLOTS.length / 2) { console.error("::error::More than half of the topics have no fresh items"); process.exit(1); }
