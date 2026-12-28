// Which old stories may be deleted. Pure logic, so it can be tested without a database.
export const DEFAULT_DAYS = 30, MIN_DAYS = 7, MAX_DAYS = 365, KEEP_NEWEST = 12;

/** Reads the admin setting. Nothing is deleted until the owner switches it on in the admin panel. */
export function readRetention(cfg = {}) {
  const n = Number(cfg.retentionDays);
  const days = Number.isInteger(n) && n >= MIN_DAYS && n <= MAX_DAYS ? n : DEFAULT_DAYS;
  return { on: cfg.autoDelete === true, days };
}

const ms = (t) => (t?.toMillis ? t.toMillis() : t ? +new Date(t) : NaN);
const when = (a) => ms(a.publishedAt) || ms(a.createdAt);

/** Only AI stories (never the owner's own), older than `days`, and always leaving the newest published ones. */
export function expired(articles, days, now = Date.now(), keep = KEEP_NEWEST) {
  const cutoff = now - days * 86400e3;
  const safe = new Set(articles.filter((a) => a.status === "published" && when(a)).sort((a, b) => when(b) - when(a)).slice(0, keep).map((a) => a.id));
  return articles.filter((a) => a.source === "ai" && a.generatedBy === "AI" && when(a) < cutoff && !safe.has(a.id));
}
