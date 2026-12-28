// News comes from the public RSS feeds of the publishers. No API key, no search quota.
// A feed that is down is skipped, so one broken address never stops a batch.
const F = {
  bbc: "https://feeds.bbci.co.uk/sport/football/rss.xml",
  guardian: "https://www.theguardian.com/football/rss",
  espn: "https://www.espn.com/espn/rss/soccer/news",
  cnnSport: "https://www.cnnindonesia.com/olahraga/rss",
  antaraBola: "https://www.antaranews.com/rss/olahraga-sepakbola.xml",
  detikBola: "https://sport.detik.com/sepakbola/rss",
  hypebeast: "https://hypebeast.com/feed",
  soccerbible: "https://www.soccerbible.com/rss",
  footyHeadlines: "https://www.footyheadlines.com/feeds/posts/default?alt=rss",
  versus: "https://versus.uk.com/feed",
  cnnEkonomi: "https://www.cnnindonesia.com/ekonomi/rss",
  cnnNasional: "https://www.cnnindonesia.com/nasional/rss",
  antaraEkonomi: "https://www.antaranews.com/rss/ekonomi.xml",
  antaraPolitik: "https://www.antaranews.com/rss/politik.xml",
  tempoNasional: "https://rss.tempo.co/nasional",
};
export const FEEDS = F;

const POLITICS = /\b(partai|dpr|dprd|mpr|presiden|wapres|menteri|kabinet|pemilu|pilkada|pilpres|koalisi|ketum|fraksi|ruu|gubernur|parlemen|legislat\w*|pdip|gerindra|golkar|nasdem|pkb|pks|demokrat|psi)\b/i;

// The ten slots of one batch. `policy` is the key of the auto-publish switch in the admin panel.
// `match` / `not` choose which feed items are offered to the writer. `photos` are the fallback photo subjects.
export const SLOTS = [
  { policy: "football", category: "football", topic: "Football transfer news: confirmed deals and credible reports",
    feeds: ["bbc", "guardian", "espn", "cnnSport"], match: /\b(transfers?|signs?|signed|signing|deal|loan|bid|contract|joins?|move|target|transfer|kontrak|rekrut|gabung|pinjam)\b/i,
    photos: ["Wembley Stadium", "Football boot"] },
  { policy: "football", category: "football", topic: "Indonesian domestic league: latest results and storylines",
    feeds: ["cnnSport", "antaraBola", "detikBola"], match: /\b(super league|liga 1|liga 2|bri|persib|persija|persebaya|arema|psm|bali united|borneo|psim|persis|madura|persik|dewa united|bhayangkara|persita|malut|semen padang|pss|psis)\b/i,
    photos: ["Jakarta International Stadium", "Gelora Bandung Lautan Api Stadium", "Gelora Bung Tomo Stadium"] },
  { policy: "football", category: "football", topic: "European football: the biggest storyline across the top leagues",
    feeds: ["bbc", "guardian", "espn", "cnnSport", "detikBola"], match: /\b(la liga|serie a|bundesliga|ligue 1|real madrid|barcelona|barca|atletico|juventus|milan|inter|napoli|roma|bayern|dortmund|psg|paris|spanish|italian|german|french|liga spanyol|liga italia|liga jerman)\b/i,
    photos: ["Camp Nou", "San Siro", "Allianz Arena"] },
  { policy: "football", category: "football", topic: "Premier League: latest results, injuries and title or relegation picture",
    feeds: ["bbc", "guardian", "espn", "cnnSport", "detikBola"], match: /\b(premier league|liga inggris|arsenal|chelsea|liverpool|man(chester)? (utd|united|city)|tottenham|spurs|newcastle|aston villa|everton|west ham|brighton|fulham|brentford|palace|bournemouth|forest|wolves|leeds|sunderland|coventry)\b/i,
    photos: ["Old Trafford", "Emirates Stadium", "Anfield", "Stamford Bridge (stadium)"] },
  { policy: "football", category: "football", topic: "Champions League and other European club competitions",
    feeds: ["bbc", "guardian", "espn", "cnnSport", "detikBola"], match: /\b(champions league|europa league|conference league|uefa|liga champions|liga europa|ucl)\b/i,
    photos: ["Santiago Bernabéu Stadium", "Johan Cruyff Arena"] },
  { policy: "football", category: "football", topic: "Indonesia national team (Timnas) and PSSI news",
    feeds: ["cnnSport", "antaraBola", "detikBola"], match: /\b(timnas|pssi|garuda|erick thohir|naturalisasi|aff|sea games)\b/i,
    photos: ["Gelora Bung Karno Stadium"] },
  { policy: "football", category: "football", topic: "International football: national teams, qualifiers, AFC and world tournaments",
    feeds: ["bbc", "guardian", "espn", "cnnSport", "antaraBola"], match: /\b(world cup|piala dunia|afcon|africa cup|asian cup|piala asia|afc|fifa|qualif\w+|kualifikasi|nations league|national team|copa america|euro 20\d\d|international)\b/i,
    photos: ["Lusail Stadium", "MetLife Stadium", "Estadio Azteca"] },
  { policy: "culture", category: "culture", topic: "Football culture: fan culture, kits, terrace style and football-meets-streetwear stories",
    feeds: ["hypebeast", "soccerbible", "footyHeadlines", "versus", "guardian"], match: /\b(football|soccer|jerseys?|kits?|fans?|supporters?|ultras|terrace|fc|world cup|streetwear)\b/i,
    photos: ["Football culture", "Yellow Wall", "Association football culture"] },
  { policy: "indonesia", category: "indonesia", topic: "Indonesia current affairs that are NOT party politics: economy, society, events, infrastructure",
    feeds: ["cnnEkonomi", "antaraEkonomi", "tempoNasional", "cnnNasional"], not: POLITICS,
    photos: ["Jakarta", "Bank Indonesia", "Port of Tanjung Priok", "Whoosh (high-speed rail)"] },
  { policy: "politics", category: "indonesia", topic: "Indonesian politics: government, parliament and policy developments",
    feeds: ["antaraPolitik", "tempoNasional", "cnnNasional"], match: POLITICS,
    photos: ["DPR/MPR Building", "Merdeka Palace", "Nusantara (city)"] },
];

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", pound: "£", euro: "€" };
const chr = (n) => { try { return String.fromCodePoint(n); } catch { return ""; } };
export const decode = (s) => String(s || "")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => chr(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => chr(+n))
  .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
// feeds escape HTML once or twice, so decode, drop the tags, then decode what is left
export const plain = (s) => decode(decode(s).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim() : "";
};
export function parseFeed(xml, source = "") {
  const blocks = String(xml).match(/<(item|entry)(\s[^>]*)?>[\s\S]*?<\/\1>/gi) || [];
  return blocks.map((b) => {
    const href = b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)/i) || b.match(/<link[^>]*href=["']([^"']+)/i);
    const link = decode(tag(b, "link") || (href ? href[1] : "")).trim();
    const date = new Date(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    const text = plain(tag(b, "description") || tag(b, "summary") || tag(b, "content:encoded"));
    return { title: plain(tag(b, "title")), link, text: text.slice(0, 900), date, source };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link) && !isNaN(i.date));
}

export async function loadFeeds(names, log = console.log) {
  const out = {};
  await Promise.all(names.map(async (n) => {
    try {
      const r = await fetch(F[n], { signal: AbortSignal.timeout(20000), headers: { "user-agent": "Mozilla/5.0 (compatible; JournalFeedReader/1.0)", accept: "application/rss+xml, application/xml, text/xml, */*" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      out[n] = parseFeed(await r.text(), new URL(F[n]).hostname.replace(/^(www|feeds|rss|sport)\./, ""));
      if (!out[n].length) throw new Error("no items");
    } catch (e) { out[n] = []; log(`feed ${n}: ${e.message}`); }
  }));
  return out;
}

const MAX_AGE_H = 60, MAX_ITEMS = 24;
/** Newest matching items for one slot, without links that were already used. */
export function pick(slot, feeds, used, now = Date.now()) {
  const seen = new Set();
  return slot.feeds.flatMap((f) => feeds[f] || [])
    .filter((i) => {
      const t = `${i.title} ${i.text}`, age = now - i.date;
      if (age > MAX_AGE_H * 3600e3 || age < -6 * 3600e3) return false;
      if (used.has(i.link) || seen.has(i.link)) return false;
      if (slot.match && !slot.match.test(t)) return false;
      if (slot.not && slot.not.test(t)) return false;
      seen.add(i.link); return true;
    })
    .sort((a, b) => b.date - a.date).slice(0, MAX_ITEMS);
}
