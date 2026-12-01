/**
 * Decides what a form question is, and whether we are allowed to answer it.
 *
 * Order matters and is the core policy of the extension:
 *   1. Blockers first. Self-identification (EEO), identity numbers, pay,
 *      legal attestations and other people's details are never filled,
 *      even if a profile value or saved answer would match.
 *   2. The user's own saved answers.
 *   3. Built-in profile fields.
 */
import type { ControlText } from "./labels.ts";
import type { FieldKey, SavedAnswer } from "./profile.ts";

export type BlockReason = "self-id" | "identity" | "compensation" | "legal" | "other-person" | "history";

export type Classification =
  | { type: "key"; key: FieldKey; confidence: number }
  | { type: "answer"; answer: SavedAnswer; confidence: number }
  | { type: "blocked"; reason: BlockReason }
  | { type: "unknown" };

export const BLOCK_MESSAGES: Record<BlockReason, string> = {
  "self-id": "Voluntary self-identification: answer it yourself.",
  identity: "ID number or date of birth: never filled.",
  compensation: "Pay question: depends on the role, answer it yourself.",
  legal: "Signature, consent or certification: read and answer it yourself.",
  "other-person": "Asks about another person (emergency contact, reference).",
  history: "Part of an employment or education history entry.",
};

const BLOCKERS: [BlockReason, RegExp][] = [
  ["identity", /social security|\bssn\b|\bsin\b number|date of birth|birth ?date|\bdob\b|\bage\b|how old|passport|driver'?s? licen[cs]e number|national id|tax id/],
  [
    "self-id",
    /gender|\bsex\b|pronoun|\brace\b|ethnic|hispanic|latin[oax]|veteran|disabilit|disabled|sexual orientation|transgender|lgbt|religio|marital|self[- ]identif/,
  ],
  ["compensation", /salary|compensation|desired pay|pay expectation|expected pay|hourly rate|rate expectation/],
  [
    "legal",
    /signature|\bsign\b|e-?sign|certify|attest|i acknowledge|acknowledg|i agree|agree to|consent|terms (and|&) conditions|privacy (policy|notice)|background check|true and complete|initials/,
  ],
];

const OTHER_PERSON = /emergency|reference|referee|referred by|referrer|supervisor|manager'?s|spouse|guardian|next of kin|recruiter name|employee'?s name/;
const HISTORY_SECTION = /employment history|work history|work experience|previous employ|prior employ|education|school|university|college|degree/;

interface Rule {
  key: FieldKey;
  label: RegExp;
  hints?: RegExp;
  autocomplete?: string[];
  inputType?: string;
  not?: RegExp;
  /** Generic wording ("Company", "Title"): suggested, but not ticked by default. */
  weak?: RegExp;
}

const RULES: Rule[] = [
  { key: "needsSponsorship", label: /sponsor/ },
  {
    key: "workAuthorized",
    label: /authori[sz]ed to work|eligible to work|legally (able|permitted) to work|right to work|work authori[sz]ation|authori[sz]ation to work/,
  },
  { key: "howHeard", label: /how did you (hear|find|learn)|where did you (hear|find|learn)|referral source|how you heard/ },
  { key: "preferredName", label: /preferred (first )?name|nick ?name|name you go by|goes by/, hints: /preferred ?name|nickname/ },
  {
    key: "firstName",
    label: /\b(legal )?first name\b|\bgiven name\b|^first$/,
    hints: /\bfirst ?name\b|\bfname\b|given ?name/,
    autocomplete: ["given-name"],
  },
  {
    key: "lastName",
    label: /\b(legal )?last name\b|\bfamily name\b|\bsurname\b|^last$/,
    hints: /\blast ?name\b|\blname\b|family ?name|surname/,
    autocomplete: ["family-name"],
  },
  {
    key: "fullName",
    label: /^(your |full |legal |applicant )?name$|\bfull (legal )?name\b|^legal name$/,
    hints: /^(full ?name|name|applicant name)$/,
    autocomplete: ["name"],
    not: /company|school|employer|user ?name|file/,
  },
  {
    key: "email",
    label: /e-?mail/,
    hints: /e-?mail/,
    autocomplete: ["email"],
    inputType: "email",
  },
  {
    key: "phone",
    label: /phone|mobile|cell\b|telephone/,
    hints: /phone|mobile|\btel\b/,
    autocomplete: ["tel", "tel-national"],
    inputType: "tel",
    not: /type|extension|\bext\b|country code|phone code|dial code|can we text|sms|consent/,
  },
  {
    key: "addressLine1",
    label: /street|^address( line)? ?1?$|mailing address|home address|residential address|street address|address line 1/,
    hints: /address ?(line)? ?1|street/,
    autocomplete: ["address-line1", "street-address"],
    not: /e-?mail|web|\bip\b|line 2|apt|suite|unit/,
  },
  { key: "city", label: /\bcity\b|\btown\b/, hints: /\bcity\b/, autocomplete: ["address-level2"], not: /birth|state|,/ },
  {
    key: "state",
    label: /^state$|\bstate\b(\/| or | ?\/ ?)?(province|region)?$|^province|^region$|state of residence/,
    hints: /^state$|province|region/,
    autocomplete: ["address-level1"],
    not: /statement|united states/,
  },
  { key: "postalCode", label: /\bzip\b|postal|post ?code|zip ?code/, hints: /zip|postal/, autocomplete: ["postal-code"] },
  {
    key: "country",
    label: /\bcountry\b/,
    hints: /^country$/,
    autocomplete: ["country", "country-name"],
    not: /code|citizen|countries|dial/,
  },
  {
    key: "location",
    label: /^location$|current location|^(city,? state)$|city and state|where are you (currently )?(located|based)|^location \(city\)$/,
    hints: /^location$/,
  },
  { key: "linkedin", label: /linked ?in/, hints: /linked ?in/ },
  { key: "github", label: /git ?hub/, hints: /git ?hub/ },
  {
    key: "portfolio",
    label: /portfolio|personal (web ?)?site|^website$|website url|personal url|^other website$/,
    hints: /portfolio|website/,
    autocomplete: ["url"],
    not: /company|linked ?in|git ?hub/,
  },
  {
    key: "currentCompany",
    label: /current (company|employer)|most recent (company|employer)|^company$|^employer$|^current employer$/,
    hints: /current ?company|org$/,
    autocomplete: ["organization"],
    weak: /^(company|employer)$/,
  },
  {
    key: "currentTitle",
    label: /current (job )?title|current (role|position)|most recent (job )?title|^(job )?title$/,
    hints: /current ?title|job ?title/,
    autocomplete: ["organization-title"],
    weak: /^(job )?title$/,
  },
];

const SOURCE_CONFIDENCE: Record<ControlText["source"], number> = {
  "aria-labelledby": 0.92,
  label: 0.92,
  "aria-label": 0.9,
  legend: 0.9,
  nearby: 0.8,
  placeholder: 0.72,
  none: 0,
};

export const AUTO_FILL_THRESHOLD = 0.75;

export interface ClassifyInput {
  text: ControlText;
  section: string;
  inputType?: string;
}

export function classify(input: ClassifyInput, answers: readonly SavedAnswer[] = []): Classification {
  const { text, section } = input;
  const label = text.label;
  const everything = `${label} ${text.hints}`;

  for (const [reason, re] of BLOCKERS) {
    if (re.test(everything) || (reason !== "legal" && re.test(text.autocomplete))) return { type: "blocked", reason };
  }
  if (text.autocomplete === "bday" || text.autocomplete.startsWith("bday-") || text.autocomplete === "sex") {
    return { type: "blocked", reason: text.autocomplete === "sex" ? "self-id" : "identity" };
  }
  if (OTHER_PERSON.test(everything) || OTHER_PERSON.test(section)) return { type: "blocked", reason: "other-person" };

  // Saved answers: longest match wins so a specific question beats a generic one.
  if (label) {
    const hit = [...answers]
      .filter((a) => a.match.trim().length >= 4 && label.includes(a.match.trim().toLowerCase()))
      .sort((a, b) => b.match.length - a.match.length)[0];
    if (hit) return { type: "answer", answer: hit, confidence: 0.88 };
  }

  const inHistory = HISTORY_SECTION.test(section);

  for (const rule of RULES) {
    if (rule.not && rule.not.test(everything)) continue;
    let confidence = 0;
    if (rule.autocomplete && rule.autocomplete.includes(text.autocomplete.split(/\s+/).pop() ?? "")) confidence = 0.98;
    else if (label && rule.label.test(label)) confidence = SOURCE_CONFIDENCE[text.source];
    else if (rule.hints && rule.hints.test(text.hints)) confidence = 0.68;
    else if (rule.inputType && input.inputType === rule.inputType && !label) confidence = 0.7;
    if (!confidence) continue;

    if (rule.weak && rule.weak.test(label) && confidence < 0.98) confidence = 0.6;
    if (inHistory && (rule.key === "currentCompany" || rule.key === "currentTitle" || rule.key === "city" || rule.key === "state" || rule.key === "location")) {
      return { type: "blocked", reason: "history" };
    }
    return { type: "key", key: rule.key, confidence };
  }
  return { type: "unknown" };
}
