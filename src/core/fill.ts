/**
 * Writes chosen answers into the page.
 *
 * Frameworks like React keep their own copy of an input's value and only learn
 * about changes through events. Setting `el.value = x` updates the DOM but not
 * React's state, so the form "forgets" it on the next render or submits empty.
 * We call the native value setter from the element's prototype and then fire
 * input/change/blur, the same sequence a person typing would produce.
 *
 * This module never clicks submit, never touches file inputs and never fills a
 * field that already has an answer.
 */
import { scanPage, findByRef, type ScannedField } from "./scan.ts";
import { isSelect, isTextArea, normalize, optionLabel, type Control } from "./labels.ts";
import type { Profile } from "./profile.ts";

export const HIGHLIGHT = "0 0 0 2px #2f7d4f";

type UndoEntry =
  | { kind: "value"; el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement; previous: string; style: string }
  | { kind: "radio"; group: HTMLInputElement[]; target: HTMLInputElement; previous: HTMLInputElement | null; style: string };

const undoStacks = new WeakMap<Document, UndoEntry[][]>();

export interface FillReport {
  filled: { ref: string; label: string; value: string }[];
  skipped: { ref: string; label: string; why: string }[];
}

function protoSetter(el: Element, prop: "value" | "checked"): (v: unknown) => void {
  const win = el.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  if (!win) throw new Error("Element is not attached to a window");
  const proto =
    isTextArea(el)
      ? win.HTMLTextAreaElement.prototype
      : isSelect(el)
        ? win.HTMLSelectElement.prototype
        : win.HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, prop);
  if (!desc?.set) throw new Error(`No native ${prop} setter`);
  const set = desc.set;
  return (v) => set.call(el, v);
}

function fire(el: Element, type: string, Ctor: new (type: string, init?: EventInit) => Event = Event) {
  el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: false }));
}

export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const win = el.ownerDocument.defaultView as Window & typeof globalThis;
  fire(el, "focus", win.FocusEvent);
  protoSetter(el, "value")(value);
  fire(el, "input", win.InputEvent ?? win.Event);
  fire(el, "change");
  fire(el, "blur", win.FocusEvent);
}

function radioGroup(first: HTMLInputElement): HTMLInputElement[] {
  if (!first.name) return [first];
  const scope = first.form ?? (first.getRootNode() as Document | ShadowRoot);
  return Array.from(scope.querySelectorAll<HTMLInputElement>("input[type=radio]")).filter((r) => r.name === first.name);
}

function highlight(el: HTMLElement): string {
  const previous = el.style.getPropertyValue("box-shadow");
  el.style.setProperty("box-shadow", HIGHLIGHT);
  return previous;
}

/**
 * Fills the fields whose refs the user ticked. The page is scanned again first,
 * so a field that changed since the popup's scan (now has a value, disappeared,
 * became blocked) is skipped instead of overwritten.
 */
export function fillPage(doc: Document, profile: Profile, refs: readonly string[]): FillReport {
  const fresh = new Map<string, ScannedField>(scanPage(doc, profile).fields.map((f) => [f.ref, f]));
  const report: FillReport = { filled: [], skipped: [] };
  const batch: UndoEntry[] = [];

  for (const ref of refs) {
    const field = fresh.get(ref);
    const el = findByRef(doc, ref) as Control | null;
    if (!field || !el) {
      report.skipped.push({ ref, label: field?.label ?? ref, why: "Field is no longer on the page." });
      continue;
    }
    if ((field.status !== "ready" && field.status !== "suggested") || field.proposed == null) {
      report.skipped.push({ ref, label: field.label, why: field.note ?? `Status is ${field.status}.` });
      continue;
    }

    if (field.kind === "radio") {
      const group = radioGroup(el as HTMLInputElement);
      const target = group.find((r) => optionLabel(r) === normalize(field.proposed!));
      if (!target) {
        report.skipped.push({ ref, label: field.label, why: "Option disappeared." });
        continue;
      }
      const previous = group.find((r) => r.checked) ?? null;
      target.click(); // a real click: React and most libraries listen for it
      batch.push({ kind: "radio", group, target, previous, style: highlight(target.parentElement ?? target) });
    } else if (isSelect(el)) {
      const option = Array.from(el.options).find((o) => normalize(o.text) === normalize(field.proposed!));
      if (!option) {
        report.skipped.push({ ref, label: field.label, why: "Option disappeared." });
        continue;
      }
      batch.push({ kind: "value", el, previous: el.value, style: highlight(el) });
      setNativeValue(el, option.value);
    } else {
      batch.push({ kind: "value", el, previous: el.value, style: highlight(el) });
      setNativeValue(el, field.proposed);
    }
    report.filled.push({ ref, label: field.label, value: field.proposed });
  }

  if (batch.length) {
    const stack = undoStacks.get(doc) ?? [];
    stack.push(batch);
    if (stack.length > 20) stack.shift();
    undoStacks.set(doc, stack);
  }
  return report;
}

/** Reverts the most recent fill on this page. Returns how many fields were restored. */
export function undoLastFill(doc: Document): number {
  const stack = undoStacks.get(doc) ?? [];
  // Single-page apps swap whole forms; a batch whose fields are gone cannot be undone.
  const alive = (e: UndoEntry) => (e.kind === "value" ? e.el.isConnected : e.target.isConnected);
  let batch: UndoEntry[] | undefined;
  while ((batch = stack.pop())) {
    batch = batch.filter(alive);
    if (batch.length) break;
  }
  if (!batch) return 0;
  for (const entry of [...batch].reverse()) {
    if (entry.kind === "value") {
      setNativeValue(entry.el, entry.previous);
      entry.el.style.setProperty("box-shadow", entry.style);
    } else {
      if (entry.previous) entry.previous.click();
      else {
        for (const r of entry.group) {
          if (r.checked) {
            protoSetter(r, "checked")(false);
            fire(r, "input");
            fire(r, "change");
          }
        }
      }
      (entry.target.parentElement ?? entry.target).style.setProperty("box-shadow", entry.style);
    }
  }
  return batch.length;
}
