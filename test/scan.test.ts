import { beforeEach, describe, expect, it } from "vitest";
import { scanPage, type ScannedField } from "../src/core/scan.ts";
import { PROFILE, loadFixture } from "./helpers.ts";

const find = (fields: ScannedField[], label: string | RegExp) => {
  const f = fields.find((x) => (typeof label === "string" ? x.label === label : label.test(x.label)));
  if (!f) throw new Error(`no field ${label}; have: ${fields.map((x) => x.label).join(" | ")}`);
  return f;
};
const summary = (fields: ScannedField[]) => Object.fromEntries(fields.map((f) => [f.label, `${f.status}${f.proposed ? `=${f.proposed}` : ""}`]));

describe("greenhouse-style form", () => {
  beforeEach(() => loadFixture("greenhouse-style.html"));

  it("proposes the applicant's details and picks Yes/No options", () => {
    const s = summary(scanPage(document, PROFILE).fields);
    expect(s).toMatchObject({
      "first name": "ready=Alex",
      "last name": "ready=Rivera",
      email: "ready=alex.rivera@example.com",
      phone: "ready=(714) 555-0142",
      "linkedin profile": "ready=https://www.linkedin.com/in/example",
      website: "ready=https://example.dev",
      "are you legally authorized to work in the united states?": "ready=Yes",
      "will you now or in the future require sponsorship for employment visa status?": "ready=No",
      "how did you hear about this job?": "ready=LinkedIn",
      "resume/cv": "manual",
      "why do you want to work here?": "unknown",
    });
  });

  it("blocks every self-identification question, even with a value available", () => {
    const { fields } = scanPage(document, PROFILE);
    for (const label of ["gender", "are you hispanic/latino?", "veteran status", "disability status"]) {
      const f = find(fields, label);
      expect(f.status).toBe("blocked");
      expect(f.proposed).toBeUndefined();
    }
  });

  it("marks required fields and never lists the submit button", () => {
    const { fields } = scanPage(document, PROFILE);
    expect(find(fields, "first name").required).toBe(true);
    expect(find(fields, "phone").required).toBe(false);
    expect(fields.some((f) => /submit/.test(f.label))).toBe(false);
  });

  it("leaves fields the user already answered alone", () => {
    (document.getElementById("email") as HTMLInputElement).value = "other@example.com";
    (document.getElementById("q3") as HTMLSelectElement).value = "0";
    const { fields } = scanPage(document, PROFILE);
    expect(find(fields, "email").status).toBe("has-value");
    expect(find(fields, /legally authorized/).status).toBe("has-value");
  });

  it("says 'no-value' when the profile lacks the answer", () => {
    const { fields } = scanPage(document, { fields: { email: "a@b.co" }, answers: [] });
    expect(find(fields, "first name")).toMatchObject({ status: "no-value", key: "firstName" });
  });
});

describe("lever-style form (labels wrap the input)", () => {
  beforeEach(() => loadFixture("lever-style.html"));

  it("reads wrapping labels, builds full name and location, skips the consent box", () => {
    const s = summary(scanPage(document, PROFILE).fields);
    expect(s).toMatchObject({
      "full name": "ready=Alex Rivera",
      email: "ready=alex.rivera@example.com",
      "current company": "ready=Example Labs",
      "current location": "ready=Costa Mesa, CA",
      "linkedin url": "ready=https://www.linkedin.com/in/example",
      "github url": "ready=https://github.com/example",
      "portfolio url": "ready=https://example.dev",
      "i agree to be contacted about future roles": "blocked",
    });
  });

  it("uses the placeholder when it is the only text, and finds nothing to fill there", () => {
    const f = find(scanPage(document, PROFILE).fields, /cover letter/);
    expect(f.status).toBe("unknown");
  });
});

describe("ashby-style form (aria-labelledby, radio groups)", () => {
  beforeEach(() => loadFixture("ashby-style.html"));

  it("handles radio groups with a nearby question or a legend", () => {
    const { fields } = scanPage(document, PROFILE);
    expect(find(fields, /authorized to work/)).toMatchObject({ kind: "radio", status: "ready", proposed: "Yes" });
    expect(find(fields, /visa sponsorship/)).toMatchObject({ kind: "radio", status: "ready", proposed: "No" });
    // One entry per group, not per radio button.
    expect(fields.filter((f) => f.kind === "radio")).toHaveLength(2);
  });

  it("uses saved answers, and sends custom dropdowns and dates to the user", () => {
    const s = summary(scanPage(document, PROFILE).fields);
    expect(s).toMatchObject({
      name: "ready=Alex Rivera",
      "preferred first name": "ready=Al",
      "how many years of experience do you have with react?": "ready=4",
      location: "manual",
      "earliest start date": "manual",
      pronouns: "blocked",
      "what are your salary expectations?": "blocked",
    });
  });

  it("ignores hidden and display:none controls and type=hidden inputs", () => {
    const labels = scanPage(document, PROFILE).fields.map((f) => f.label);
    expect(labels).not.toContain("hidden email");
    expect(labels.some((l) => /also hidden|csrf/.test(l))).toBe(false);
  });
});

describe("workday-style form (sections matter)", () => {
  beforeEach(() => loadFixture("workday-style.html"));

  it("fills the applicant's address and maps CA → California, United States → USA option", () => {
    const { fields } = scanPage(document, PROFILE);
    const ready = Object.fromEntries(fields.filter((f) => f.status === "ready").map((f) => [f.label, f.proposed]));
    expect(ready).toEqual({
      "given name(s)": "Alex",
      "family name": "Rivera",
      country: "United States of America",
      "address line 1": "100 Example St",
      city: "Costa Mesa",
      state: "California",
      "postal code": "92626",
      "phone number": "(714) 555-0142",
    });
  });

  it("does not put the applicant's name or phone into the emergency contact", () => {
    const { fields } = scanPage(document, PROFILE);
    const emergency = fields.filter((f) => f.ref && document.querySelector(`[data-apply-assist="${f.ref}"]`)?.id.startsWith("ec"));
    expect(emergency).toHaveLength(2);
    for (const f of emergency) expect(f.status).toBe("blocked");
  });

  it("does not treat a work-history entry as the current job", () => {
    const { fields } = scanPage(document, PROFILE);
    const ids = (f: ScannedField) => document.querySelector(`[data-apply-assist="${f.ref}"]`)?.id;
    for (const id of ["wt", "wc", "wl"]) {
      const f = fields.find((x) => ids(x) === id)!;
      expect(f.status === "blocked" || f.status === "suggested" || f.status === "unknown").toBe(true);
      expect(f.status).not.toBe("ready");
    }
  });

  it("blocks date of birth, SSN and the e-signature, and ignores phone device type / code", () => {
    const s = summary(scanPage(document, PROFILE).fields);
    expect(s["date of birth"]).toBe("blocked");
    expect(s["social security number"]).toBe("blocked");
    expect(s["please type your full name as your electronic signature"]).toBe("blocked");
    expect(s["phone device type"]).toBe("unknown");
    expect(s["country phone code"]).toBe("unknown");
    expect(s["address line 2"]).toBe("unknown");
  });
});

describe("scan edge cases", () => {
  it("finds controls inside open shadow roots", () => {
    document.body.innerHTML = `<div id="host"></div>`;
    const root = document.getElementById("host")!.attachShadow({ mode: "open" });
    root.innerHTML = `<label for="e">Email</label><input id="e">`;
    const { fields } = scanPage(document, PROFILE);
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({ status: "ready", key: "email" });
  });

  it("reports no-option when no single option fits", () => {
    document.body.innerHTML = `<label for="c">Country</label><select id="c"><option value="">Select</option><option>Canada</option><option>Mexico</option></select>`;
    expect(scanPage(document, PROFILE).fields[0]).toMatchObject({ status: "no-option" });
  });

  it("refs are stable across scans", () => {
    loadFixture("greenhouse-style.html");
    const a = scanPage(document, PROFILE).fields.map((f) => f.ref);
    const b = scanPage(document, PROFILE).fields.map((f) => f.ref);
    expect(b).toEqual(a);
  });

  it("ignores password and disabled inputs", () => {
    document.body.innerHTML = `<label>Email <input type="email" disabled></label><label>Password <input type="password"></label>`;
    expect(scanPage(document, PROFILE).fields).toHaveLength(0);
  });
});
