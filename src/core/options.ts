/**
 * Picks the option in a <select> or radio group that matches a desired answer.
 * Returns null rather than guess when zero or several options fit.
 */
import { normalize } from "./labels.ts";

const US_STATES: Record<string, string> = {
  al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california", co: "colorado",
  ct: "connecticut", de: "delaware", dc: "district of columbia", fl: "florida", ga: "georgia",
  hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa", ks: "kansas", ky: "kentucky",
  la: "louisiana", me: "maine", md: "maryland", ma: "massachusetts", mi: "michigan", mn: "minnesota",
  ms: "mississippi", mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada", nh: "new hampshire",
  nj: "new jersey", nm: "new mexico", ny: "new york", nc: "north carolina", nd: "north dakota",
  oh: "ohio", ok: "oklahoma", or: "oregon", pa: "pennsylvania", ri: "rhode island", sc: "south carolina",
  sd: "south dakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont", va: "virginia",
  wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming", pr: "puerto rico",
};

const COUNTRY_ALIASES: string[][] = [
  ["united states", "united states of america", "usa", "us", "u.s.", "u.s.a."],
  ["united kingdom", "uk", "great britain", "england"],
  ["turkey", "türkiye", "turkiye"],
];

const PLACEHOLDER = /^(-+|select( one| an option)?(\.\.\.)?|choose( one)?(\.\.\.)?|please select(\.\.\.)?|none selected)?$/;

function clean(s: string): string {
  return normalize(s).replace(/[.。]$/, "");
}

/** All spellings that mean the same thing as `value`. */
export function equivalents(value: string): string[] {
  const v = clean(value);
  const out = new Set([v]);
  const st = US_STATES[v];
  if (st) out.add(st);
  for (const [abbr, name] of Object.entries(US_STATES)) if (name === v) out.add(abbr);
  for (const group of COUNTRY_ALIASES) if (group.includes(v)) group.forEach((g) => out.add(g));
  return [...out];
}

function yesNo(v: string): "yes" | "no" | null {
  if (/^(yes|y|true)$/.test(v)) return "yes";
  if (/^(no|n|false)$/.test(v)) return "no";
  return null;
}

function wordIn(haystack: string, needle: string): boolean {
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}([^\\p{L}\\p{N}]|$)`, "u").test(haystack);
}

export interface OptionLike {
  label: string;
  value: string;
}

export function chooseOption(options: readonly OptionLike[], desired: string): number | null {
  const want = clean(desired);
  if (!want) return null;
  const candidates = options
    .map((o, i) => ({ i, label: clean(o.label), value: clean(o.value) }))
    .filter((o) => !PLACEHOLDER.test(o.label) || o.value !== "");
  const usable = candidates.filter((o) => !PLACEHOLDER.test(o.label));

  const unique = (hits: typeof usable): number | null => (hits.length === 1 ? hits[0]!.i : null);

  // 1. Exact label or value, including equivalent spellings.
  const eq = equivalents(want);
  const exact = usable.filter((o) => eq.includes(o.label) || eq.includes(o.value));
  if (exact.length) return unique(exact);

  // 2. Yes/No questions: options like "Yes, I am authorized" or "No, I will not require sponsorship".
  const yn = yesNo(want);
  if (yn) {
    const hits = usable.filter((o) => new RegExp(`^${yn}\\b`).test(o.label));
    return unique(hits);
  }

  // 3. Unique containment either way, only for meaningful lengths.
  if (want.length >= 3) {
    const hits = usable.filter(
      (o) => eq.some((e) => e.length >= 3 && wordIn(o.label, e)) || (o.label.length >= 3 && wordIn(want, o.label)),
    );
    return unique(hits);
  }
  return null;
}
