import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { directBridge, type PageBridge } from "../src/core/bridge.ts";
import type { LogEntry } from "../src/core/log.ts";
import type { Profile } from "../src/core/profile.ts";
import { App } from "../src/popup/App.tsx";
import type { Store } from "../src/popup/storage.ts";
import { PROFILE } from "./helpers.ts";

function fakeStore(profile: Profile = PROFILE) {
  const state = { profile: structuredClone(profile), log: [] as LogEntry[] };
  const store: Store = {
    loadProfile: async () => structuredClone(state.profile),
    saveProfile: async (p) => void (state.profile = p),
    loadLog: async () => state.log,
    saveLog: async (l) => void (state.log = l),
  };
  return { store, state };
}

/** The application form lives in its own frame, like the real page next to the popup. */
function formFrame(fixture: string): Document {
  const iframe = document.createElement("iframe");
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument!;
  doc.body.innerHTML = readFileSync(resolve(process.cwd(), "test/fixtures", fixture), "utf8");
  doc.title = "Acme - Software Engineer";
  return doc;
}

/** jsdom frames are about:blank; pretend the form is on a Lever URL for the log. */
function bridgeAt(doc: Document, url = "https://jobs.lever.co/acme/123/apply?lever-source=x"): PageBridge {
  const b = directBridge(doc);
  return { ...b, scan: async (p) => ({ ...(await b.scan(p)), url }) };
}

const now = () => new Date("2026-12-01T16:00:00Z");

describe("popup", () => {
  let page: Document;
  beforeEach(() => {
    page = formFrame("lever-style.html");
  });
  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("scans, shows groups, fills only ticked fields, logs the application", async () => {
    const { store, state } = fakeStore();
    render(<App bridge={bridgeAt(page)} store={store} now={now} />);
    fireEvent.click(await screen.findByRole("button", { name: "Scan this page" }));

    const willFill = await screen.findByRole("group", { name: /Will fill/ });
    const boxes = within(willFill).getAllByRole("checkbox");
    expect(boxes.length).toBe(8);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole("group", { name: /Needs you/ })).toHaveProperty("textContent", expect.stringMatching(/attach it yourself/));

    // Untick "current company"
    fireEvent.click(within(willFill).getByRole("checkbox", { name: /current company/ }));
    fireEvent.click(screen.getByRole("button", { name: "Fill 7 fields" }));

    expect(await screen.findByRole("status")).toHaveProperty("textContent", expect.stringMatching(/Filled 7 fields/));
    expect((page.querySelector("[name=name]") as HTMLInputElement).value).toBe("Alex Rivera");
    expect((page.querySelector("[name=org]") as HTMLInputElement).value).toBe("");
    expect(state.log).toEqual([
      { url: "https://jobs.lever.co/acme/123/apply", company: "Acme", title: "Acme - Software Engineer", filledAt: "2026-12-01T16:00:00.000Z", fieldsFilled: 7 },
    ]);

    // The user submits on the page, then says so.
    fireEvent.click(screen.getByRole("button", { name: "I submitted it" }));
    await waitFor(() => expect(state.log[0]?.submittedAt).toBe("2026-12-01T16:00:00.000Z"));
  });

  it("undo puts the page back", async () => {
    const { store } = fakeStore();
    render(<App bridge={bridgeAt(page)} store={store} now={now} />);
    fireEvent.click(await screen.findByRole("button", { name: "Scan this page" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Fill 8 fields$/ }));
    await screen.findByRole("status");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect((page.querySelector("[name=email]") as HTMLInputElement).value).toBe(""));
  });

  it("an empty profile sends you to set it up; saving validates", async () => {
    const { store, state } = fakeStore({ fields: {}, answers: [] });
    render(<App bridge={bridgeAt(page)} store={store} now={now} />);
    fireEvent.click(await screen.findByRole("button", { name: "Set up profile" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "not-an-email" } });
    expect(screen.getByText("Email does not look valid.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "  alex@example.com " } });
    fireEvent.click(screen.getByRole("button", { name: "Add saved answer" }));
    fireEvent.change(screen.getByLabelText("Question text 1"), { target: { value: "years of experience" } });
    fireEvent.change(screen.getByLabelText("Answer 1"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await screen.findByText("Saved on this device.");
    expect(state.profile).toEqual({ fields: { email: "alex@example.com" }, answers: [{ match: "years of experience", answer: "4" }] });
  });

  it("without a page bridge (chrome:// pages) it explains instead of crashing", async () => {
    const { store } = fakeStore();
    render(<App bridge={null} store={store} now={now} />);
    fireEvent.click(await screen.findByRole("button", { name: "Scan this page" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/cannot be read/);
  });

  it("log tab lists entries", async () => {
    const { store, state } = fakeStore();
    state.log = [{ url: "https://jobs.lever.co/acme/1", company: "Acme", title: "SWE", filledAt: "2026-11-30T10:00:00Z", fieldsFilled: 4 }];
    render(<App bridge={null} store={store} now={now} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Log (1)" }));
    expect(screen.getByText("Acme")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark submitted" }));
    await waitFor(() => expect(state.log[0]?.submittedAt).toBeDefined());
  });
});

describe("forms in another frame (separate JS realm)", () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("selects, textareas and radios are recognised and filled across realms", async () => {
    const page = formFrame("workday-style.html");
    expect(page.defaultView).not.toBe(window); // really another realm
    const bridge = directBridge(page);
    const scan = await bridge.scan(PROFILE);
    const ready = scan.fields.filter((f) => f.status === "ready");
    expect(ready.map((f) => f.label)).toEqual(expect.arrayContaining(["country", "state"]));
    await bridge.fill(PROFILE, ready.map((f) => f.ref));
    expect((page.getElementById("st") as HTMLSelectElement).value).toBe("CA");
    expect((page.getElementById("country") as HTMLSelectElement).value).toBe("US");
  });
});
