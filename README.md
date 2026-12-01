# apply-assist

A Chrome extension (Manifest V3) that fills job application forms from a profile you keep on your own device. It **never submits**, **never uploads files**, and **never sends your data anywhere**. You review every answer and press Submit yourself.

I built it because I fill a lot of applications. The same twelve fields come up again and again, and the existing autofill tools either want an account and a cloud copy of your resume, or they guess at questions they shouldn't answer for you.

```
popup (React)                      page (any tab, any same-site frame)
 ├─ Profile  ── chrome.storage.local (this device only, not synced)
 ├─ Fill ───── chrome.scripting.executeScript ──► content.js
 │                (only after you open the popup)   ├─ scan: label → question → proposed answer
 │                                                  └─ fill: native setter + input/change/blur, undo
 └─ Log ────── which postings you filled, when, "I submitted it", CSV export
```

## What it does

1. **Scan.** For every visible control it works out the question from `<label for>`, a wrapping label, `aria-labelledby`, `aria-label`, a fieldset legend, nearby text or the placeholder, in that order of trust. It also notes the section the control is in (the nearest heading or legend).
2. **Classify.** Each question becomes a profile field (first name, email, state, LinkedIn, work authorization…), one of your saved answers, or nothing. Every match carries a confidence. Generic wording like "Company" or "Title" is only a suggestion and is not ticked by default.
3. **Show the plan.** The popup groups fields into *Will fill*, *Suggestions*, *Needs you* and *Already answered*. You untick anything you don't want.
4. **Fill.** Values are written in a way frameworks like React accept (below). Filled fields get a green outline, and **Undo** puts the page back.
5. **Log.** The posting is added to a local list. Only you can mark it submitted, since the extension can't see that. You can export the list as CSV.

## Design decisions

**Never-fill rules come first.** Some questions are refused before saved answers or profile fields are even looked at:

| Reason | Examples |
|---|---|
| Voluntary self-identification | gender, race, Hispanic/Latino, veteran, disability, pronouns |
| Identity | date of birth, age, SSN, passport/licence numbers |
| Pay | salary expectations, desired pay |
| Legal | signatures, "I certify…", consent and privacy checkboxes |
| Someone else | anything under *Emergency contact* / *References*, "referred by" |
| History | company/title/location inside a *Work experience* or *Education* entry |

A saved answer for "gender" is still not used. These questions are either personal, legally meaningful, or about another person. A tool should not answer them for you just because it can.

**Sections matter.** Workday-style forms ask for "Name" and "Phone Number" twice: once for you, once for your emergency contact. The classifier reads the section heading, so your phone number never ends up in the emergency contact block.

**React-safe writes.** Setting `input.value = "x"` changes the DOM, but React keeps its own copy of the value and never hears about the change. The form looks filled and then submits empty. Instead the extension calls the *native* value setter from the element's prototype and dispatches `focus → input → change → blur`, the same sequence typing produces. Radios get a real `click()`. A test proves the plain assignment fails and the native setter works against a real React 19 controlled form, and the e2e test checks the same thing in Chromium.

**Re-check at fill time.** The popup's scan can go stale. When you press Fill, the page is scanned again, and a field you typed into in the meantime (or that disappeared) is skipped, never overwritten.

**Pick an option, or pick nothing.** Selects and radio groups match on exact text, US state code ↔ name, country aliases (US/USA/United States of America, Turkey/Türkiye) and long-form Yes/No ("Yes, I am authorized…"). Partial matches have to be a whole word and unique: "CA" never picks *Canada*, and "Iowa" never picks *Virginia*. If two options fit, the field goes to *Needs you* instead of a guess.

**Small permission surface.** `activeTab`, `scripting` and `storage`, plus host access to five applicant-tracking hosts (Greenhouse, Lever, Ashby, Workday, Gem). The host access is there because forms are often iframes from those hosts embedded in a company's careers page, and `activeTab` only covers the top page. There is no `<all_urls>`, no `tabs`, no background worker and no network code. The extension pages' CSP has `connect-src 'none'`. The content script is injected only when you open the popup, and it holds no data: the popup sends the profile with each request.

**Frames.** Every frame Chrome lets it into is scanned, and refs are prefixed with the frame id. Chrome silently skips frames from sites without permission. The popup counts the iframes it saw against the frames that answered and tells you, instead of claiming the page has no form.

**Testable seams.** The popup talks to the page through a small `PageBridge` interface. In the extension that's `chrome.scripting`. In tests and the dev harness it calls the same `handle()` on a document directly.

## How it was tested

- **134 Vitest tests** (jsdom + React Testing Library):
  - 79 classifier cases: profile fields, never-fill rules, look-alikes such as "Phone Device Type", "Country Phone Code", "Address Line 2" and "Company website", confidence levels, saved-answer precedence.
  - Scans of four synthetic forms written in the labelling styles of Greenhouse, Lever, Ashby and Workday (see `test/fixtures/README.md`), plus shadow DOM, hidden/disabled/password fields and stable refs.
  - Fill and undo on plain HTML, radio groups, and a React-controlled form. These include the proof that `el.value =` does not reach React state.
  - Option matching, CSV export (formula injection: `=HYPERLINK(…)` is written as text), URL de-duplication across tracking parameters, profile validation.
  - The popup end to end against a form in a separate iframe realm.
- **5 Playwright tests in real Chromium** with the built extension loaded. They open the popup page (with `?tab=<id>`, since Playwright can't click the toolbar icon) and drive a React form served from 127.0.0.1. They check that React's own state has the values, the gender select is untouched, the form is not submitted, and the page can still be edited afterwards. Further tests cover undo, a same-origin embedded iframe, a cross-origin iframe without permission (left untouched, with the popup saying so), and that the release manifest asks for nothing extra.
- **Mutation check:** 12 deliberate breakages (skip the never-fill rules, ignore sections, let saved answers beat them, plain `value =`, overwrite answered fields, `instanceof` across realms, substring option matching, CSV escaping off, scan hidden fields, and more). Ten failed the suite straight away. One survivor, substring option matching, was a real gap: a new test now fails it. The other, skipping the status re-check at fill time, turned out to be equivalent: blocked and already-answered fields never carry a proposed value, so they are refused one step earlier anyway.
- **Browser check:** the dev harness (`npm run dev`) at desktop and 375 px width. That check found a real bug the jsdom tests had missed: `instanceof HTMLSelectElement` is false for a select inside an iframe (each frame has its own classes), so selects in frames were skipped. The core now uses tag-name checks, and a test covers it.

```bash
npm ci
npm run typecheck && npm test        # unit + component
npx playwright install chromium
npm run test:e2e                     # builds dist-e2e/ and runs real Chromium
npm run build                        # dist/ → chrome://extensions → Load unpacked
npm run dev                          # harness at http://localhost:5188 (no extension APIs)
```

The e2e build differs from the release build in two ways only: it adds `http://127.0.0.1/*` (where the test forms are served) and a test-only public `key` so the extension id is fixed. The e2e suite asserts that neither of these is in the release manifest.

## Honest limits

- **Tested on synthetic forms only.** The fixtures copy the labelling patterns of common ATS pages, not their markup. I have not yet run it across a set of live postings and measured how much it fills correctly, so there are no real-world accuracy numbers here.
- **Custom dropdowns are not filled.** Comboboxes built from divs (React-Select, Workday's prompt fields, location autocompletes) go to *Needs you*. Driving them reliably needs per-widget code.
- **No file uploads, checkboxes or date pickers**, by design for the first two. Dates are on the list.
- **English labels only.** The rules are English regexes.
- **Cross-site frames** need host permission. Only the five ATS hosts are listed, so a form framed from any other site has to be opened in its own tab.
- **The profile is stored unencrypted** in `chrome.storage.local`, like any extension's local data. It doesn't hold IDs or passwords, and the extension refuses to fill those anyway.
- **"Submitted" is self-reported.** The extension can't see whether you pressed Submit.
- Not published to the Chrome Web Store.

## Layout

```
src/core/       framework-free logic: labels, classify, options, scan, fill, log, profile, bridge
src/content/    the injected script (exposes handle() on the isolated-world global)
src/popup/      React 19 popup, chrome bridge, storage
scripts/        esbuild build + manifest (release vs e2e)
test/           Vitest + fixtures
e2e/            Playwright spec, React test form, static server
harness/        dev page: popup + synthetic form side by side
```

MIT licensed.
