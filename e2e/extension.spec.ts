/**
 * Loads the built extension (dist-e2e) into real Chromium and drives the
 * popup against synthetic forms served from 127.0.0.1.
 *
 * The popup is opened as a normal tab with ?tab=<id> because Playwright cannot
 * click the toolbar icon. Everything after that is the shipped code path:
 * chrome.scripting.executeScript into the form's tab and frames.
 */
import { test as base, chromium, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { E2E_EXTENSION_ID } from "../scripts/manifest.mjs";

const ORIGIN = "http://127.0.0.1:4317";
const EXT = resolve("dist-e2e");

const PROFILE = {
  fields: {
    firstName: "Alex",
    lastName: "Rivera",
    email: "alex.rivera@example.com",
    phone: "(714) 555-0142",
    state: "CA",
    linkedin: "https://www.linkedin.com/in/example",
    portfolio: "https://example.dev",
    workAuthorized: "Yes",
    needsSponsorship: "No",
    howHeard: "LinkedIn",
  },
  answers: [],
};

const test = base.extend<{ context: BrowserContext; popupFor: (form: Page) => Promise<Page> }>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    await use(context);
    await context.close();
  },
  popupFor: async ({ context }, use) => {
    await use(async (form) => {
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${E2E_EXTENSION_ID}/popup.html`);
      // Seed the profile and find the form's tab id from inside the extension.
      const tabId = await popup.evaluate(
        async ({ profile, url }) => {
          await chrome.storage.local.set({ profile });
          const tabs = await chrome.tabs.query({ url: "http://127.0.0.1/*" });
          return tabs.find((t) => t.url === url)?.id;
        },
        { profile: PROFILE, url: form.url() },
      );
      expect(tabId).toBeTruthy();
      await popup.goto(`chrome-extension://${E2E_EXTENSION_ID}/popup.html?tab=${tabId}`);
      return popup;
    });
  },
});

test("the release manifest asks for no more than it needs", async () => {
  const { manifest } = await import("../scripts/manifest.mjs");
  const m = manifest();
  expect(m.permissions.sort()).toEqual(["activeTab", "scripting", "storage"]);
  expect(JSON.stringify(m)).not.toMatch(/<all_urls>|127\.0\.0\.1|"key"|webRequest|cookies|tabs"|history/);
  expect(m.content_security_policy.extension_pages).toContain("connect-src 'none'");
  const built = JSON.parse(await readFile("dist-e2e/manifest.json", "utf8"));
  expect(built.host_permissions).toContain("http://127.0.0.1/*");
});

test("fills a React-controlled form: React state updates, self-ID is left alone, nothing is submitted", async ({ context, popupFor }) => {
  const form = await context.newPage();
  await form.goto(`${ORIGIN}/react`);
  const popup = await popupFor(form);

  await popup.getByRole("button", { name: "Scan this page" }).click();
  const willFill = popup.getByRole("group", { name: /Will fill/ });
  await expect(willFill.getByRole("checkbox")).toHaveCount(5);
  await expect(popup.getByRole("group", { name: /Needs you/ })).toContainText("gender");

  await popup.getByRole("button", { name: "Fill 5 fields" }).click();
  await expect(popup.getByRole("status")).toContainText("Filled 5 fields");

  const state = JSON.parse((await form.locator("#react-state").textContent()) ?? "{}");
  expect(state).toEqual({ first: "Alex", last: "Rivera", email: "alex.rivera@example.com", state: "CA", auth: "Y", gender: "" });
  await expect(form.locator("#submitted")).toHaveText("not submitted");

  // The page still works normally afterwards: a person can edit a filled field.
  await form.locator("#first").fill("Alexandra");
  await expect(form.locator("#react-state")).toContainText('"first":"Alexandra"');

  // The application log picked it up, with the company from the page title.
  await popup.getByRole("tab", { name: "Log (1)" }).click();
  await expect(popup.getByText("Example Co", { exact: true })).toBeVisible();
});

test("undo restores the React form", async ({ context, popupFor }) => {
  const form = await context.newPage();
  await form.goto(`${ORIGIN}/react`);
  const popup = await popupFor(form);
  await popup.getByRole("button", { name: "Scan this page" }).click();
  await popup.getByRole("button", { name: /^Fill \d+ fields$/ }).click();
  await expect(form.locator("#react-state")).toContainText('"email":"alex.rivera@example.com"');
  await popup.getByRole("button", { name: "Undo" }).click();
  await expect(form.locator("#react-state")).toContainText('"email":""');
  await expect(form.locator("#react-state")).toContainText('"state":""');
});

test("reaches a same-origin iframe (embedded job board)", async ({ context, popupFor }) => {
  const form = await context.newPage();
  await form.goto(`${ORIGIN}/embedded`);
  await form.frameLocator("#frame").locator("#first_name").waitFor();
  const popup = await popupFor(form);
  await popup.getByRole("button", { name: "Scan this page" }).click();
  await popup.getByRole("button", { name: /^Fill \d+ fields$/ }).click();
  const frame = form.frameLocator("#frame");
  await expect(frame.locator("#first_name")).toHaveValue("Alex");
  await expect(frame.locator("#q3")).toHaveValue("1");
  await expect(frame.locator("#gender")).toHaveValue("");
  await expect(popup.getByRole("note")).toHaveCount(0);
});

test("a cross-origin frame without host permission is not touched", async ({ context, popupFor }) => {
  const form = await context.newPage();
  await form.goto(`${ORIGIN}/cross-origin`);
  await form.frameLocator("#frame").locator("#first_name").waitFor();
  const popup = await popupFor(form);
  await popup.getByRole("button", { name: "Scan this page" }).click();
  // Chrome skips the frame silently; the popup says so instead of pretending the page is empty.
  await expect(popup.getByText("No form fields found on this page.")).toBeVisible();
  await expect(popup.getByRole("note")).toContainText("1 embedded frame from another site could not be read");
  await expect(form.frameLocator("#frame").locator("#first_name")).toHaveValue("");
});
