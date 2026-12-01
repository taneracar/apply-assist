/**
 * Reads the form controls on a page and proposes an answer for each one.
 * Pure DOM reading: nothing on the page changes here except a data attribute
 * used to find the same control again when filling.
 */
import { BLOCK_MESSAGES, AUTO_FILL_THRESHOLD, classify, type Classification } from "./classify.ts";
import { describeControl, groupQuestion, isInput, isSelect, isTextArea, optionLabel, sectionOf, type Control, type ControlText } from "./labels.ts";
import { chooseOption } from "./options.ts";
import { valueFor, type FieldKey, type Profile } from "./profile.ts";

export const REF_ATTR = "data-apply-assist";

export type ControlKind = "text" | "textarea" | "select" | "radio" | "checkbox" | "file" | "combobox" | "date";

export type FieldStatus =
  | "ready" // will be filled
  | "suggested" // we have a guess, but the user has to tick it
  | "has-value" // already answered on the page; left alone
  | "blocked" // policy: never filled
  | "no-value" // recognised, but the profile has no value for it
  | "no-option" // recognised, but no option matched the profile value
  | "manual" // file upload, custom dropdown, checkbox, date
  | "unknown";

export interface ScannedField {
  ref: string;
  kind: ControlKind;
  label: string;
  required: boolean;
  status: FieldStatus;
  key?: FieldKey;
  /** The saved-answer question text this field matched. */
  answerMatch?: string;
  /** What would be written (text) or chosen (option label). */
  proposed?: string;
  confidence: number;
  note?: string;
}

export interface ScanResult {
  url: string;
  title: string;
  fields: ScannedField[];
  /** Embedded http(s) frames in this document; lets the popup notice frames it could not reach. */
  frames: number;
  /** Set by the popup bridge: frames Chrome would not let us read (another site, no permission). */
  unreachedFrames?: number;
}

const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "search", "number"]);

/** The option's own text as the page shows it, for the popup. */
function displayLabel(r: HTMLInputElement): string {
  const raw = r.labels?.[0]?.textContent ?? r.getAttribute("aria-label") ?? r.value;
  return raw.replace(/\s+/g, " ").trim() || optionLabel(r);
}

let refCounter = 0;
function refFor(el: Element): string {
  let ref = el.getAttribute(REF_ATTR);
  if (!ref) {
    ref = `f${++refCounter}`;
    el.setAttribute(REF_ATTR, ref);
  }
  return ref;
}

function isHidden(el: Element): boolean {
  if ((el as HTMLElement).hidden || el.closest("[hidden], [aria-hidden='true'], [inert]")) return true;
  const view = el.ownerDocument.defaultView;
  for (let n: Element | null = el; n; n = n.parentElement) {
    const style = view?.getComputedStyle(n);
    if (style && (style.display === "none" || style.visibility === "hidden")) return true;
  }
  return false;
}

/** Every form control, including those inside open shadow roots. */
export function collectControls(root: ParentNode): Control[] {
  const out: Control[] = [];
  const walk = (node: ParentNode) => {
    node.querySelectorAll("input, select, textarea").forEach((el) => out.push(el as Control));
    node.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) walk(el.shadowRoot);
    });
  };
  walk(root);
  return out.filter((el) => {
    if (isInput(el) && ["hidden", "submit", "button", "reset", "image", "password"].includes(el.type)) return false;
    return !el.disabled && !isHidden(el);
  });
}

function kindOf(el: Control): ControlKind | null {
  if (isSelect(el)) return "select";
  if (isTextArea(el)) return "textarea";
  const role = el.getAttribute("role");
  if (role === "combobox" || el.getAttribute("aria-autocomplete") === "list") return "combobox";
  if (el.type === "radio") return "radio";
  if (el.type === "checkbox") return "checkbox";
  if (el.type === "file") return "file";
  if (["date", "month", "datetime-local", "week", "time"].includes(el.type)) return "date";
  return TEXT_TYPES.has(el.type) ? "text" : null;
}

function hasValue(el: Control, kind: ControlKind, group: HTMLInputElement[]): boolean {
  if (kind === "radio") return group.some((r) => r.checked);
  if (isSelect(el)) {
    const opt = el.selectedOptions[0];
    return !!opt && opt.value !== "" && !/^(select|choose|please|--)/i.test(opt.text.trim());
  }
  return el.value.trim() !== "";
}

function desiredFor(c: Classification, profile: Profile): string {
  if (c.type === "key") return valueFor(profile, c.key);
  if (c.type === "answer") return c.answer.answer;
  return "";
}

export function scanPage(doc: Document, profile: Profile): ScanResult {
  const controls = collectControls(doc);
  const fields: ScannedField[] = [];
  const seenGroups = new Set<string>();

  for (const el of controls) {
    const kind = kindOf(el);
    if (!kind) continue;

    let group: HTMLInputElement[] = [];
    let text: ControlText;
    if (kind === "radio") {
      const input = el as HTMLInputElement;
      const scope = input.form ?? (input.getRootNode() as Document | ShadowRoot);
      const groupKey = `${input.form ? refFor(input.form) : "doc"}:${input.name}`;
      if (!input.name || seenGroups.has(groupKey)) {
        if (!input.name) group = [input];
        else continue;
      } else {
        seenGroups.add(groupKey);
        group = Array.from(scope.querySelectorAll<HTMLInputElement>("input[type=radio]")).filter((r) => r.name === input.name);
      }
      text = groupQuestion(group[0]!);
    } else {
      text = describeControl(el);
    }

    const ref = refFor(kind === "radio" ? group[0]! : el);
    const required = el.required || el.getAttribute("aria-required") === "true" || (kind === "radio" && group.some((r) => r.required));
    const base = { ref, kind, label: text.label || text.hints || "(no label)", required };
    const c = classify({ text, section: sectionOf(el), inputType: isInput(el) ? el.type : undefined }, profile.answers);

    if (c.type === "blocked") {
      fields.push({ ...base, status: "blocked", confidence: 0, note: BLOCK_MESSAGES[c.reason] });
      continue;
    }
    const meta = c.type === "key" ? { key: c.key } : c.type === "answer" ? { answerMatch: c.answer.match } : {};

    if (kind === "file") {
      fields.push({ ...base, status: "manual", confidence: 0, note: "File upload: attach it yourself." });
      continue;
    }
    if (kind === "checkbox" || kind === "combobox" || kind === "date") {
      const why = kind === "checkbox" ? "Checkbox" : kind === "combobox" ? "Custom dropdown" : "Date picker";
      fields.push({ ...base, ...meta, status: "manual", confidence: 0, note: `${why}: not filled automatically.` });
      continue;
    }
    if (c.type === "unknown") {
      fields.push({ ...base, status: "unknown", confidence: 0 });
      continue;
    }
    if (hasValue(el, kind, group)) {
      fields.push({ ...base, ...meta, status: "has-value", confidence: c.confidence, note: "Already has an answer." });
      continue;
    }

    const desired = desiredFor(c, profile);
    if (!desired) {
      fields.push({ ...base, ...meta, status: "no-value", confidence: c.confidence, note: "Add this to your profile." });
      continue;
    }

    let proposed = desired;
    if (kind === "select" || kind === "radio") {
      const options =
        kind === "select"
          ? Array.from((el as HTMLSelectElement).options).map((o) => ({ label: o.text.replace(/\s+/g, " ").trim(), value: o.value }))
          : group.map((r) => ({ label: displayLabel(r), value: r.value }));
      const idx = chooseOption(options, desired);
      if (idx == null) {
        fields.push({ ...base, ...meta, status: "no-option", confidence: c.confidence, note: `No single option matches "${desired}".` });
        continue;
      }
      proposed = options[idx]!.label;
    }
    const status = c.confidence >= AUTO_FILL_THRESHOLD ? "ready" : "suggested";
    fields.push({ ...base, ...meta, status, proposed, confidence: c.confidence });
  }

  const frames = Array.from(doc.querySelectorAll<HTMLIFrameElement>("iframe[src], frame[src]")).filter((f) => /^https?:/.test(f.src)).length;
  return { url: doc.location?.href ?? "", title: doc.title, fields, frames };
}

/** Finds a control (or the first radio of a group) by its ref, including inside shadow roots. */
export function findByRef(doc: Document, ref: string): Control | null {
  if (!/^f\d+$/.test(ref)) return null; // refs are ours: no selector injection
  const sel = `[${REF_ATTR}="${ref}"]`;
  const direct = doc.querySelector(sel);
  if (direct) return direct as Control;
  for (const el of doc.querySelectorAll("*")) {
    const hit = el.shadowRoot?.querySelector(sel);
    if (hit) return hit as Control;
  }
  return null;
}
