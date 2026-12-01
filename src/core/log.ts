/**
 * A local list of applications: which posting, when it was filled, whether the
 * user marked it submitted. The extension cannot see whether a form was really
 * submitted, so "submitted" is only ever set by the user.
 */

export interface LogEntry {
  url: string;
  company: string;
  title: string;
  filledAt: string; // ISO
  submittedAt?: string;
  fieldsFilled: number;
}

const TRACKING_PARAMS = /^(utm_.*|gh_src|gh_jid_src|source|src|ref|lever-source|lever-origin|trk|refId|trackingId|ashby_jid_src)$/i;

/** Same posting reached from LinkedIn, an email and a bookmark should be one entry. */
export function canonicalUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  u.pathname = u.pathname.replace(/\/+$/, "") || "/";
  return u.toString();
}

const ATS_HOSTS: [RegExp, (u: URL) => string | undefined][] = [
  [/(^|\.)greenhouse\.io$/, (u) => u.pathname.split("/").filter(Boolean)[0]],
  [/^jobs\.lever\.co$/, (u) => u.pathname.split("/").filter(Boolean)[0]],
  [/^jobs\.ashbyhq\.com$/, (u) => u.pathname.split("/").filter(Boolean)[0]],
  [/\.myworkdayjobs\.com$/, (u) => u.hostname.split(".")[0]],
  [/^jobs\.gem\.com$/, (u) => u.pathname.split("/").filter(Boolean)[0]],
];

function titleCase(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Best guess at the company from the URL, else from the page title. The user can edit it. */
export function guessCompany(url: string, pageTitle: string): string {
  try {
    const u = new URL(url);
    for (const [host, pick] of ATS_HOSTS) {
      if (host.test(u.hostname)) {
        const slug = pick(u);
        if (slug && !/^(jobs|embed|job-boards|boards)$/i.test(slug)) return titleCase(slug);
      }
    }
  } catch {
    /* fall through */
  }
  const m = pageTitle.match(/\bat\s+([^|–—-]+)/i) ?? pageTitle.match(/[|–—-]\s*([^|–—-]+)$/);
  return m?.[1]?.trim() ?? "";
}

/** Adds or refreshes the entry for this posting. Never clears a submittedAt the user set. */
export function recordFill(log: readonly LogEntry[], entry: Omit<LogEntry, "url"> & { url: string }): LogEntry[] {
  const url = canonicalUrl(entry.url);
  const existing = log.find((e) => e.url === url);
  if (!existing) return [{ ...entry, url }, ...log];
  return log.map((e) =>
    e.url === url
      ? { ...e, filledAt: entry.filledAt, fieldsFilled: Math.max(e.fieldsFilled, entry.fieldsFilled), company: e.company || entry.company, title: e.title || entry.title }
      : e,
  );
}

export function markSubmitted(log: readonly LogEntry[], url: string, when: string): LogEntry[] {
  const key = canonicalUrl(url);
  return log.map((e) => (e.url === key ? { ...e, submittedAt: when } : e));
}

/**
 * CSV for a spreadsheet. Cells that start with = + - @ (or a tab/CR) are prefixed
 * with ' so a page title like "=HYPERLINK(...)" cannot become a formula.
 */
export function toCsv(log: readonly LogEntry[]): string {
  const cell = (v: string | number | undefined) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [["company", "title", "url", "filled_at", "submitted_at", "fields_filled"]];
  for (const e of log) rows.push([e.company, e.title, e.url, e.filledAt, e.submittedAt ?? "", String(e.fieldsFilled)]);
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
