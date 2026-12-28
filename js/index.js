import { db, F } from "./firebase.js";
import { mountChrome, $, esc, dayLabel, catLabel, photoHTML, langOf, tagHTML, rowHTML, errBox } from "./common.js?v=7";

const cat = new URLSearchParams(location.search).get("cat");
mountChrome({ active: cat || "latest" });
document.title = (cat ? `${catLabel(cat)} — ` : "") + "FvcktheRules Journal";

const feed = $("#feed"), top = $("#lead");
const STEP = 14;

async function load() {
  try {
    const snap = await F.getDocs(F.query(
      F.collection(db, "articles"), F.where("status", "==", "published"),
      F.orderBy("publishedAt", "desc"), F.limit(60)));
    const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    render(cat ? all.filter((a) => a.category === cat) : all, all);
  } catch (e) { console.error(e); top.innerHTML = ""; feed.innerHTML = errBox(e); }
}

/* first real word of the title, drawn big behind the photo in the Warna theme */
const word = (t) => (String(t).match(/\p{L}{3,}/u) || ["FTR"])[0];

function render(items, all) {
  const title = `<h1 class="${cat ? "page-title" : "vh"}">${esc(cat ? catLabel(cat) : "Latest stories")}</h1>`;
  if (!items.length) {
    top.innerHTML = `<div class="wrap">${title}<p class="page-sub">No stories in this section yet.${all.length ? " Here is the latest from the other sections." : " Check back soon."}</p></div>`;
    if (all.length) list(all);
    return;
  }
  const [lead, ...rest] = items;
  top.innerHTML = `<div class="wrap">${title}
    <a class="lead" data-kata="${esc(word(lead.title))}" style="--n:${word(lead.title).length}" href="article.html?id=${esc(lead.id)}">${lead.image ? `<div class="pic">${photoHTML(lead, { sizes: "(max-width:900px) 100vw, 660px", eager: true })}</div>` : ""}
      <div class="lead-body"><div class="meta">${tagHTML(lead)}<time>${dayLabel(lead.publishedAt)}</time></div>
      <h2${langOf(lead)}>${esc(lead.title)}</h2><p${langOf(lead)}>${esc(lead.summary)}</p></div></a></div>`;
  list(rest);
}

/* Day by day, a first batch and then more on request. The number shown is kept in the history entry, so Back returns to the same list. */
function list(items) {
  let shown = history.state?.shown || STEP;
  const draw = () => {
    const days = [];
    let photos = 0;
    items.slice(0, shown).forEach((a) => {
      const label = dayLabel(a.publishedAt || a.createdAt);
      if (days.at(-1)?.label !== label) days.push({ label, rows: "" });
      days.at(-1).rows += rowHTML(a, { wide: !!a.image && photos++ % 4 === 2 });   // every fourth photo runs large
    });
    feed.innerHTML = days.map((d) => `<section class="group"><div class="wrap"><h2 class="day">${esc(d.label)}</h2><div class="rows">${d.rows}</div></div></section>`).join("")
      + (items.length > shown ? `<p class="wrap more-row"><button class="btn ghost" id="moreBtn">Show more stories</button></p>` : "");
    $("#moreBtn")?.addEventListener("click", () => {
      const from = shown; shown += STEP;
      history.replaceState({ ...history.state, shown }, "");
      draw();
      feed.querySelectorAll(".row h3 a")[from]?.focus({ preventScroll: true });
    });
  };
  draw();
}

async function side() {
  let terrace = "";
  try {
    const s = await F.getDocs(F.query(F.collection(db, "posts"), F.where("status", "==", "published"), F.orderBy("createdAt", "desc"), F.limit(1)));
    if (!s.empty) {
      const p = s.docs[0].data();
      const txt = (p.label ? p.label + ". " : "") + p.content;
      terrace = `<div class="box"><h3>From the terrace</h3><p>${esc(txt.length > 200 ? txt.slice(0, 200) + "…" : txt)}</p><a class="btn sm" href="discussion.html">Join the discussion</a></div>`;
    }
  } catch {}
  $("#side").innerHTML = terrace + `<div class="box turf"><h3>The store</h3><p>Limited runs, pre-orders and the archive live on the main site.</p><a class="btn bib sm" href="https://fucktherules.my.id/">Visit FvcktheRules</a></div>`;
}

load(); side();
