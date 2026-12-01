import { describe, expect, it } from "vitest";
import { classify, type Classification } from "../src/core/classify.ts";
import type { ControlText } from "../src/core/labels.ts";

const t = (label: string, extra: Partial<ControlText> = {}): ControlText => ({
  label,
  source: "label",
  hints: "",
  autocomplete: "",
  ...extra,
});
const keyOf = (c: Classification) => (c.type === "key" ? c.key : c.type === "blocked" ? `blocked:${c.reason}` : c.type);

describe("classify: profile fields from labels", () => {
  const cases: [string, string][] = [
    ["first name", "firstName"],
    ["legal first name", "firstName"],
    ["given name(s)", "firstName"],
    ["last name", "lastName"],
    ["family name", "lastName"],
    ["surname", "lastName"],
    ["preferred first name", "preferredName"],
    ["name", "fullName"],
    ["full name", "fullName"],
    ["full legal name", "fullName"],
    ["email", "email"],
    ["email address", "email"],
    ["e-mail", "email"],
    ["confirm email", "email"],
    ["phone", "phone"],
    ["phone number", "phone"],
    ["mobile phone", "phone"],
    ["address line 1", "addressLine1"],
    ["street address", "addressLine1"],
    ["city", "city"],
    ["state", "state"],
    ["zip code", "postalCode"],
    ["postal code", "postalCode"],
    ["country", "country"],
    ["location", "location"],
    ["current location", "location"],
    ["where are you currently located", "location"],
    ["linkedin profile", "linkedin"],
    ["linkedin url", "linkedin"],
    ["github url", "github"],
    ["portfolio url", "portfolio"],
    ["website", "portfolio"],
    ["current company", "currentCompany"],
    ["current employer", "currentCompany"],
    ["current title", "currentTitle"],
    ["are you legally authorized to work in the united states?", "workAuthorized"],
    ["are you eligible to work in the us?", "workAuthorized"],
    ["will you now or in the future require sponsorship for employment visa status?", "needsSponsorship"],
    ["do you require visa sponsorship?", "needsSponsorship"],
    ["how did you hear about this job?", "howHeard"],
  ];
  it.each(cases)("%s → %s", (label, key) => {
    expect(keyOf(classify({ text: t(label), section: "" }))).toBe(key);
  });
});

describe("classify: never-fill rules win over everything", () => {
  const cases: [string, string][] = [
    ["gender", "self-id"],
    ["are you hispanic/latino?", "self-id"],
    ["veteran status", "self-id"],
    ["disability status", "self-id"],
    ["race", "self-id"],
    ["pronouns", "self-id"],
    ["sexual orientation", "self-id"],
    ["date of birth", "identity"],
    ["social security number", "identity"],
    ["what is your age?", "identity"],
    ["what are your salary expectations?", "compensation"],
    ["desired pay", "compensation"],
    ["please type your full name as your electronic signature", "legal"],
    ["i certify that the information provided is true and complete", "legal"],
    ["i agree to the privacy policy", "legal"],
    ["do you consent to receive text messages?", "legal"],
    ["emergency contact phone", "other-person"],
    ["reference name", "other-person"],
    ["referred by (employee name)", "other-person"],
    ["supervisor's email", "other-person"],
  ];
  it.each(cases)("%s → blocked:%s", (label, reason) => {
    expect(keyOf(classify({ text: t(label), section: "" }))).toBe(`blocked:${reason}`);
  });

  it("a saved answer for a self-ID question is still not used", () => {
    const c = classify({ text: t("gender"), section: "" }, [{ match: "gender", answer: "Male" }]);
    expect(c).toEqual({ type: "blocked", reason: "self-id" });
  });

  it("blocks by name/id hints when the label is missing", () => {
    expect(keyOf(classify({ text: t("", { source: "none", hints: "eeo gender" }), section: "" }))).toBe("blocked:self-id");
    expect(keyOf(classify({ text: t("", { source: "none", autocomplete: "bday" }), section: "" }))).toBe("blocked:identity");
  });

  it("uses the section: 'Phone' under Emergency Contact is someone else's phone", () => {
    expect(keyOf(classify({ text: t("phone number"), section: "emergency contact" }))).toBe("blocked:other-person");
    expect(keyOf(classify({ text: t("phone number"), section: "phone" }))).toBe("phone");
  });

  it("company/title/location inside work history are not the current job", () => {
    expect(keyOf(classify({ text: t("current company"), section: "work experience 1" }))).toBe("blocked:history");
    expect(keyOf(classify({ text: t("location"), section: "work experience 1" }))).toBe("blocked:history");
  });
});

describe("classify: things that look similar but are not", () => {
  const notKey: [string, string][] = [
    ["phone device type", "unknown"],
    ["country phone code", "unknown"],
    ["address line 2", "unknown"],
    ["company website", "unknown"],
    ["company name", "unknown"],
    ["username", "unknown"],
    ["statement of purpose", "unknown"],
    ["why do you want to work here?", "unknown"],
    ["country of citizenship", "unknown"],
  ];
  it.each(notKey)("%s → %s", (label, expected) => {
    expect(keyOf(classify({ text: t(label), section: "" }))).toBe(expected);
  });
});

describe("classify: confidence", () => {
  it("autocomplete beats everything and is near-certain", () => {
    const c = classify({ text: t("whatever", { autocomplete: "given-name" }), section: "" });
    expect(c).toMatchObject({ type: "key", key: "firstName", confidence: 0.98 });
  });

  it("generic 'Company' / 'Title' is only a suggestion", () => {
    expect(classify({ text: t("company"), section: "" })).toMatchObject({ key: "currentCompany", confidence: 0.6 });
    expect(classify({ text: t("job title"), section: "" })).toMatchObject({ key: "currentTitle", confidence: 0.6 });
  });

  it("placeholder-only labels score lower than real labels", () => {
    const real = classify({ text: t("email"), section: "" });
    const ph = classify({ text: t("email", { source: "placeholder" }), section: "" });
    expect(real.type === "key" && ph.type === "key" && real.confidence > ph.confidence).toBe(true);
  });

  it("name/id hints alone are a suggestion, below the auto-fill line", () => {
    const c = classify({ text: t("", { source: "none", hints: "applicant first name" }), section: "" });
    expect(c).toMatchObject({ key: "firstName", confidence: 0.68 });
  });
});

describe("classify: saved answers", () => {
  const answers = [
    { match: "years of experience", answer: "4" },
    { match: "years of experience with python", answer: "2" },
  ];
  it("longest matching question wins", () => {
    const c = classify({ text: t("how many years of experience with python do you have?"), section: "" }, answers);
    expect(c).toMatchObject({ type: "answer", answer: { answer: "2" } });
  });
  it("ignores saved answers shorter than 4 characters", () => {
    const c = classify({ text: t("why us?"), section: "" }, [{ match: "us", answer: "x" }]);
    expect(c.type).toBe("unknown");
  });
});
