import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fillPage, setNativeValue, undoLastFill } from "../src/core/fill.ts";
import { scanPage } from "../src/core/scan.ts";
import { PROFILE, byId, loadFixture } from "./helpers.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const readyRefs = () => scanPage(document, PROFILE).fields.filter((f) => f.status === "ready").map((f) => f.ref);

describe("fillPage on plain HTML", () => {
  beforeEach(() => loadFixture("greenhouse-style.html"));

  it("fills the ticked fields, selects options, and reports each one", () => {
    const report = fillPage(document, PROFILE, readyRefs());
    expect(byId("first_name").value).toBe("Alex");
    expect(byId("email").value).toBe("alex.rivera@example.com");
    expect(byId<HTMLSelectElement>("q3").value).toBe("1"); // "Yes"
    expect(byId<HTMLSelectElement>("q4").value).toBe("0"); // "No"
    expect(report.filled).toHaveLength(9);
    expect(report.skipped).toEqual([]);
  });

  it("only fills the refs it was given", () => {
    const first = scanPage(document, PROFILE).fields.find((f) => f.label === "first name")!;
    fillPage(document, PROFILE, [first.ref]);
    expect(byId("first_name").value).toBe("Alex");
    expect(byId("last_name").value).toBe("");
  });

  it("refuses blocked fields even if their ref is passed in", () => {
    const gender = scanPage(document, PROFILE).fields.find((f) => f.label === "gender")!;
    const report = fillPage(document, PROFILE, [gender.ref]);
    expect(byId<HTMLSelectElement>("gender").value).toBe("");
    expect(report.skipped[0]?.why).toMatch(/self-identification/i);
  });

  it("re-checks at fill time: a field the user typed into after the scan is not overwritten", () => {
    const refs = readyRefs();
    byId("email").value = "typed-by-user@example.com";
    const report = fillPage(document, PROFILE, refs);
    expect(byId("email").value).toBe("typed-by-user@example.com");
    expect(report.skipped.map((s) => s.label)).toContain("email");
  });

  it("skips refs whose element has gone", () => {
    const refs = readyRefs();
    byId("phone").remove();
    const report = fillPage(document, PROFILE, refs);
    expect(report.skipped).toHaveLength(1);
    expect(report.skipped[0]!.why).toMatch(/no longer/);
  });

  it("rejects refs that are not ours (no selector injection)", () => {
    const report = fillPage(document, PROFILE, ['"] , body, [x="']);
    expect(report.filled).toEqual([]);
  });

  it("fires input, change and blur so validation libraries see the change", () => {
    const seen: string[] = [];
    const el = byId("first_name");
    for (const type of ["focus", "input", "change", "blur"]) el.addEventListener(type, () => seen.push(type));
    fillPage(document, PROFILE, readyRefs());
    expect(seen).toEqual(["focus", "input", "change", "blur"]);
  });

  it("never touches the submit button or submits the form", () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    document.querySelector("form")!.addEventListener("submit", onSubmit);
    fillPage(document, PROFILE, readyRefs());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("highlights filled fields and undo restores values and styles", () => {
    byId("first_name").style.boxShadow = "none";
    fillPage(document, PROFILE, readyRefs());
    expect(byId("first_name").style.boxShadow).not.toBe("none");
    expect(undoLastFill(document)).toBe(9);
    expect(byId("first_name").value).toBe("");
    expect(byId("first_name").style.boxShadow).toBe("none");
    expect(byId<HTMLSelectElement>("q3").value).toBe("");
    expect(undoLastFill(document)).toBe(0);
  });

  it("undo works one fill at a time, newest first", () => {
    const fields = scanPage(document, PROFILE).fields;
    const ref = (l: string) => fields.find((f) => f.label === l)!.ref;
    fillPage(document, PROFILE, [ref("first name")]);
    fillPage(document, PROFILE, [ref("last name")]);
    undoLastFill(document);
    expect(byId("first_name").value).toBe("Alex");
    expect(byId("last_name").value).toBe("");
  });
});

describe("radio groups", () => {
  beforeEach(() => loadFixture("ashby-style.html"));

  it("clicks the matching radio and undo clears it again", () => {
    const radios = () => Array.from(document.querySelectorAll<HTMLInputElement>("input[name=auth]"));
    const changed = vi.fn();
    radios()[0]!.addEventListener("change", changed);
    fillPage(document, PROFILE, readyRefs());
    expect(radios().map((r) => r.checked)).toEqual([true, false]);
    expect(changed).toHaveBeenCalledTimes(1);
    const spons = Array.from(document.querySelectorAll<HTMLInputElement>("input[name=spons]"));
    expect(spons.map((r) => r.checked)).toEqual([false, true]);
    undoLastFill(document);
    expect(radios().map((r) => r.checked)).toEqual([false, false]);
  });
});

/** A React-controlled form, the way most application pages are built. */
function ControlledForm({ onState }: { onState: (s: Record<string, string>) => void }) {
  const [s, set] = useState({ email: "", country: "", auth: "" });
  const update = (k: keyof typeof s) => (e: { target: { value: string } }) => {
    const next = { ...s, [k]: e.target.value };
    set(next);
    onState(next);
  };
  return (
    <form>
      <label htmlFor="r-email">Email</label>
      <input id="r-email" value={s.email} onChange={update("email")} />
      <label htmlFor="r-country">Country</label>
      <select id="r-country" value={s.country} onChange={update("country")}>
        <option value="">Select…</option>
        <option value="us">United States</option>
        <option value="ca">Canada</option>
      </select>
      <fieldset>
        <legend>Are you authorized to work in the United States?</legend>
        <label>
          <input type="radio" name="auth" value="yes" checked={s.auth === "yes"} onChange={update("auth")} /> Yes
        </label>
        <label>
          <input type="radio" name="auth" value="no" checked={s.auth === "no"} onChange={update("auth")} /> No
        </label>
      </fieldset>
    </form>
  );
}

describe("React-controlled inputs", () => {
  let root: Root;
  let state: Record<string, string>;
  beforeEach(() => {
    document.body.innerHTML = `<div id="app"></div>`;
    state = {};
    root = createRoot(byId("app"));
    act(() => root.render(<ControlledForm onState={(s) => (state = s)} />));
  });
  afterEach(() => act(() => root.unmount()));

  it("plain `el.value = x` does NOT reach React state (the bug this avoids)", () => {
    const el = byId("r-email");
    act(() => {
      el.value = "x@example.com";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(state.email).toBeUndefined();
  });

  it("the native-setter fill updates React state for text, select and radio", () => {
    act(() => {
      fillPage(document, PROFILE, readyRefs());
    });
    expect(state).toEqual({ email: "alex.rivera@example.com", country: "us", auth: "yes" });
    // And React re-rendered with it, so the value survives the next render.
    expect(byId("r-email").value).toBe("alex.rivera@example.com");
    expect(byId<HTMLSelectElement>("r-country").value).toBe("us");
  });

  it("undo goes through React too", () => {
    act(() => {
      fillPage(document, PROFILE, readyRefs());
    });
    act(() => {
      undoLastFill(document);
    });
    expect(state.email).toBe("");
    expect(state.country).toBe("");
  });

  it("setNativeValue works on a textarea", () => {
    document.body.innerHTML = `<textarea id="t"></textarea>`;
    const t = byId<HTMLTextAreaElement>("t");
    setNativeValue(t, "hello");
    expect(t.value).toBe("hello");
  });
});
