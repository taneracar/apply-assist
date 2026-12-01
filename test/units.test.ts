import { describe, expect, it } from "vitest";
import { canonicalUrl, guessCompany, markSubmitted, recordFill, toCsv, type LogEntry } from "../src/core/log.ts";
import { chooseOption } from "../src/core/options.ts";
import { parseProfile, validateProfile, valueFor } from "../src/core/profile.ts";
import { normalize, splitIdentifier } from "../src/core/labels.ts";

const opts = (...labels: string[]) => labels.map((label, i) => ({ label, value: String(i) }));

describe("chooseOption", () => {
  it("matches exact labels, ignoring case and placeholders", () => {
    expect(chooseOption(opts("Select...", "Yes", "No"), "yes")).toBe(1);
    expect(chooseOption(opts("--", "Canada", "Mexico"), "MEXICO")).toBe(2);
  });
  it("maps US state codes and names both ways", () => {
    expect(chooseOption(opts("Select One", "Arizona", "California", "Nevada"), "CA")).toBe(2);
    expect(chooseOption(opts("AZ", "CA", "NV"), "California")).toBe(1);
  });
  it("knows country aliases", () => {
    expect(chooseOption(opts("Canada", "United States of America"), "United States")).toBe(1);
    expect(chooseOption(opts("Canada", "USA"), "united states")).toBe(1);
    expect(chooseOption(opts("Greece", "Türkiye"), "Turkey")).toBe(1);
  });
  it("matches long-form Yes/No options", () => {
    const o = opts("Select", "Yes, I am authorized", "No, I am not authorized");
    expect(chooseOption(o, "Yes")).toBe(1);
    expect(chooseOption(o, "no")).toBe(2);
  });
  it("does not confuse short codes with words containing them", () => {
    // "CA" must not pick Canada; "US" must not pick Russia.
    expect(chooseOption(opts("Canada", "Russia"), "CA")).toBeNull();
    expect(chooseOption(opts("Russia", "Belarus"), "US")).toBeNull();
    // "IA" (Iowa's code) is inside "Virginia" as letters, not as a word.
    expect(chooseOption(opts("Virginia", "Ohio"), "Iowa")).toBeNull();
  });
  it("returns null rather than guess when two options fit", () => {
    expect(chooseOption(opts("Yes - full time", "Yes - part time", "No"), "yes")).toBeNull();
    expect(chooseOption(opts("LinkedIn", "LinkedIn Ads"), "linkedin")).toBe(0); // exact wins
    expect(chooseOption(opts("Referral from LinkedIn", "LinkedIn job post"), "linkedin")).toBeNull();
  });
  it("unique containment works", () => {
    expect(chooseOption(opts("Company website", "LinkedIn job post", "Other"), "LinkedIn")).toBe(1);
  });
});

describe("labels helpers", () => {
  it("normalize strips required markers and whitespace", () => {
    expect(normalize("  First Name *  (required) ")).toBe("first name");
    expect(normalize("Email ✱")).toBe("email");
  });
  it("splitIdentifier turns code names into words", () => {
    expect(splitIdentifier("job_application[first_name]")).toBe("job application first name");
    expect(splitIdentifier("applicantLastName")).toBe("applicant last name");
  });
});

describe("profile", () => {
  it("derives full name and location", () => {
    const p = { fields: { firstName: "Alex", lastName: "Rivera", city: "Irvine", state: "CA" }, answers: [] };
    expect(valueFor(p, "fullName")).toBe("Alex Rivera");
    expect(valueFor(p, "location")).toBe("Irvine, CA");
    expect(valueFor({ fields: { city: "Irvine" }, answers: [] }, "location")).toBe("Irvine");
  });
  it("validates email, phone, URLs and yes/no answers", () => {
    const problems = validateProfile({
      fields: { email: "nope", phone: "12", linkedin: "linkedin.com/in/x", workAuthorized: "maybe" },
      answers: [{ match: "ab", answer: "x" }],
    });
    expect(problems.map((p) => p.key).sort()).toEqual(["answers", "email", "linkedin", "phone", "workAuthorized"]);
    expect(validateProfile({ fields: { email: "a@b.co", phone: "714 555 0142", workAuthorized: "Yes" }, answers: [] })).toEqual([]);
  });
  it("parseProfile drops unknown keys, non-strings and blanks", () => {
    const p = parseProfile({ fields: { email: " a@b.co ", ssn: "123", phone: 5, city: "  " }, answers: [{ match: "x", answer: 1 }, { match: "years", answer: "4" }] });
    expect(p).toEqual({ fields: { email: "a@b.co" }, answers: [{ match: "years", answer: "4" }] });
    expect(parseProfile(undefined)).toEqual({ fields: {}, answers: [] });
    expect(() => parseProfile("x")).toThrow();
  });
});

describe("application log", () => {
  it("canonical URLs drop tracking params, hash and trailing slash", () => {
    expect(canonicalUrl("https://job-boards.greenhouse.io/acme/jobs/123/?gh_src=abc&utm_source=li#app")).toBe("https://job-boards.greenhouse.io/acme/jobs/123");
    expect(canonicalUrl("https://jobs.lever.co/acme/uuid/apply?lever-source=LinkedIn")).toBe("https://jobs.lever.co/acme/uuid/apply");
    expect(canonicalUrl("https://x.test/apply?b=2&a=1")).toBe("https://x.test/apply?a=1&b=2");
    expect(canonicalUrl("not a url")).toBe("not a url");
  });
  it("guesses the company from ATS URLs, then the page title", () => {
    expect(guessCompany("https://jobs.lever.co/acme-robotics/123", "")).toBe("Acme Robotics");
    expect(guessCompany("https://job-boards.greenhouse.io/acme/jobs/1", "")).toBe("Acme");
    expect(guessCompany("https://acme.wd5.myworkdayjobs.com/en-US/careers", "")).toBe("Acme");
    expect(guessCompany("https://careers.example.com/x", "Software Engineer at Example Co")).toBe("Example Co");
    expect(guessCompany("https://careers.example.com/x", "Software Engineer | Example Co")).toBe("Example Co");
  });
  it("records one entry per posting and keeps the user's submitted mark", () => {
    let log: LogEntry[] = [];
    log = recordFill(log, { url: "https://jobs.lever.co/acme/1?lever-source=a", company: "Acme", title: "SWE", filledAt: "2026-12-01T10:00:00Z", fieldsFilled: 5 });
    log = markSubmitted(log, "https://jobs.lever.co/acme/1", "2026-12-01T10:05:00Z");
    log = recordFill(log, { url: "https://jobs.lever.co/acme/1?lever-source=b", company: "", title: "", filledAt: "2026-12-02T10:00:00Z", fieldsFilled: 3 });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ company: "Acme", title: "SWE", fieldsFilled: 5, submittedAt: "2026-12-01T10:05:00Z", filledAt: "2026-12-02T10:00:00Z" });
  });
  it("CSV escapes quotes, commas and spreadsheet formulas", () => {
    const csv = toCsv([{ url: "https://x.test/a", company: '=HYPERLINK("http://evil")', title: 'Engineer, "Platform"', filledAt: "2026-12-01", fieldsFilled: 2 }]);
    const [header, row] = csv.trim().split("\r\n");
    expect(header).toBe("company,title,url,filled_at,submitted_at,fields_filled");
    expect(row).toBe(`"'=HYPERLINK(""http://evil"")","Engineer, ""Platform""",https://x.test/a,2026-12-01,,2`);
    expect(toCsv([{ url: "u", company: "-1+2", title: "@x", filledAt: "d", fieldsFilled: 1 }])).toContain("'-1+2,'@x");
  });
});
