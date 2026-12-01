/**
 * The applicant profile. Stored only in chrome.storage.local on this device.
 * Everything here is something the user typed in themselves.
 */

export const PROFILE_KEYS = [
  "firstName",
  "lastName",
  "preferredName",
  "email",
  "phone",
  "addressLine1",
  "city",
  "state",
  "postalCode",
  "country",
  "linkedin",
  "github",
  "portfolio",
  "currentCompany",
  "currentTitle",
  "workAuthorized",
  "needsSponsorship",
  "howHeard",
] as const;

export type ProfileKey = (typeof PROFILE_KEYS)[number];

/** Derived keys are computed from profile keys, never stored. */
export type DerivedKey = "fullName" | "location";
export type FieldKey = ProfileKey | DerivedKey;

export interface SavedAnswer {
  /** Case-insensitive substring of the question label, e.g. "years of experience with react". */
  match: string;
  answer: string;
}

export interface Profile {
  fields: Partial<Record<ProfileKey, string>>;
  answers: SavedAnswer[];
}

export const EMPTY_PROFILE: Profile = { fields: {}, answers: [] };

export const FIELD_LABELS: Record<FieldKey, string> = {
  firstName: "First name",
  lastName: "Last name",
  preferredName: "Preferred name",
  fullName: "Full name",
  email: "Email",
  phone: "Phone",
  addressLine1: "Street address",
  city: "City",
  state: "State / region",
  postalCode: "ZIP / postal code",
  country: "Country",
  location: "Location (City, State)",
  linkedin: "LinkedIn URL",
  github: "GitHub URL",
  portfolio: "Portfolio / website",
  currentCompany: "Current company",
  currentTitle: "Current title",
  workAuthorized: "Authorized to work? (Yes/No)",
  needsSponsorship: "Needs sponsorship? (Yes/No)",
  howHeard: "How did you hear about us",
};

export function valueFor(profile: Profile, key: FieldKey): string {
  const f = profile.fields;
  const get = (k: ProfileKey) => (f[k] ?? "").trim();
  if (key === "fullName") return [get("firstName"), get("lastName")].filter(Boolean).join(" ");
  if (key === "location") return [get("city"), get("state")].filter(Boolean).join(", ");
  return get(key);
}

export interface ProfileProblem {
  key: ProfileKey | "answers";
  message: string;
}

const YES_NO = /^(yes|no)$/i;

export function validateProfile(profile: Profile): ProfileProblem[] {
  const problems: ProfileProblem[] = [];
  const f = profile.fields;
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) {
    problems.push({ key: "email", message: "Email does not look valid." });
  }
  if (f.phone && f.phone.replace(/\D/g, "").length < 7) {
    problems.push({ key: "phone", message: "Phone needs at least 7 digits." });
  }
  for (const k of ["linkedin", "github", "portfolio"] as const) {
    const v = f[k]?.trim();
    if (v && !/^https?:\/\/\S+$/i.test(v)) {
      problems.push({ key: k, message: "Use a full URL starting with https://" });
    }
  }
  for (const k of ["workAuthorized", "needsSponsorship"] as const) {
    const v = f[k]?.trim();
    if (v && !YES_NO.test(v)) problems.push({ key: k, message: "Answer Yes or No." });
  }
  profile.answers.forEach((a, i) => {
    if (a.match.trim().length < 4) {
      problems.push({ key: "answers", message: `Saved answer ${i + 1}: question text needs 4+ characters.` });
    }
  });
  return problems;
}

/** Accepts unknown JSON (storage, import file) and returns a clean Profile or throws. */
export function parseProfile(raw: unknown): Profile {
  if (raw == null) return structuredClone(EMPTY_PROFILE);
  if (typeof raw !== "object") throw new Error("Profile must be an object");
  const obj = raw as Record<string, unknown>;
  const fields: Profile["fields"] = {};
  const rawFields = (obj.fields ?? {}) as Record<string, unknown>;
  for (const k of PROFILE_KEYS) {
    const v = rawFields[k];
    if (typeof v === "string" && v.trim()) fields[k] = v.trim().slice(0, 500);
  }
  const answers: SavedAnswer[] = [];
  if (Array.isArray(obj.answers)) {
    for (const a of obj.answers) {
      if (a && typeof a === "object" && typeof a.match === "string" && typeof a.answer === "string") {
        answers.push({ match: a.match.trim().slice(0, 200), answer: a.answer.slice(0, 2000) });
      }
    }
  }
  return { fields, answers };
}
