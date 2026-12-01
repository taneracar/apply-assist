import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Profile } from "../src/core/profile.ts";

/** A made-up applicant. Not a real person. */
export const PROFILE: Profile = {
  fields: {
    firstName: "Alex",
    lastName: "Rivera",
    preferredName: "Al",
    email: "alex.rivera@example.com",
    phone: "(714) 555-0142",
    addressLine1: "100 Example St",
    city: "Costa Mesa",
    state: "CA",
    postalCode: "92626",
    country: "United States",
    linkedin: "https://www.linkedin.com/in/example",
    github: "https://github.com/example",
    portfolio: "https://example.dev",
    currentCompany: "Example Labs",
    currentTitle: "Software Engineer",
    workAuthorized: "Yes",
    needsSponsorship: "No",
    howHeard: "LinkedIn",
  },
  answers: [{ match: "years of experience do you have with react", answer: "4" }],
};

export function loadFixture(name: string): void {
  const html = readFileSync(resolve(process.cwd(), "test/fixtures", name), "utf8");
  document.body.innerHTML = html;
}

export const byId = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
