/**
 * Works out what question a form control is asking.
 *
 * Real application forms label things in many ways: <label for>, a wrapping
 * <label>, aria-labelledby, aria-label, a fieldset legend for radio groups,
 * or just a text node in a sibling div. We collect them in that order of trust.
 */

export type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

// Tag checks instead of `instanceof`: a form inside an iframe has its own
// HTMLInputElement class, so `instanceof` against ours is false there.
export const isInput = (el: Element): el is HTMLInputElement => el.tagName === "INPUT";
export const isSelect = (el: Element): el is HTMLSelectElement => el.tagName === "SELECT";
export const isTextArea = (el: Element): el is HTMLTextAreaElement => el.tagName === "TEXTAREA";

export interface ControlText {
  /** Best human-readable label, normalized. Empty if none was found. */
  label: string;
  /** Where the label came from; used to weight confidence. */
  source: "aria-labelledby" | "label" | "aria-label" | "legend" | "nearby" | "placeholder" | "none";
  /** name, id, autocomplete and placeholder tokens, normalized. */
  hints: string;
  autocomplete: string;
}

export function normalize(text: string): string {
  return text
    .replace(/[ \s]+/g, " ")
    .replace(/[*✱]+/g, " ")
    .replace(/\(required\)|\(optional\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Turns "applicant_firstName-2" into "applicant first name 2". */
export function splitIdentifier(id: string): string {
  return id
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_\-.[\]:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function textOf(el: Element | null): string {
  if (!el) return "";
  // Leave out the control's own option text and hidden helper text.
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll("select, option, input, textarea, script, style, [aria-hidden='true']").forEach((n) => n.remove());
  return normalize(clone.textContent ?? "");
}

function byIdRefs(el: Element, attr: string): string {
  const ids = el.getAttribute(attr)?.split(/\s+/).filter(Boolean) ?? [];
  const root = el.getRootNode() as Document | ShadowRoot;
  return normalize(ids.map((id) => textOf(root.getElementById?.(id) ?? null)).join(" "));
}

function labelElementText(el: Control): string {
  const labels = el.labels ? Array.from(el.labels) : [];
  if (labels.length) return normalize(labels.map(textOf).join(" "));
  // Shadow roots: el.labels does not see <label for> in some engines.
  const id = el.id;
  if (id) {
    const root = el.getRootNode() as Document | ShadowRoot;
    const lab = Array.from(root.querySelectorAll?.("label[for]") ?? []).find((l) => l.getAttribute("for") === id);
    if (lab) return textOf(lab);
  }
  return "";
}

/**
 * For a control with no proper label, look at the closest container that holds
 * exactly one control and take its text. Stops climbing once the container holds
 * other controls, so we never borrow a neighbour's question.
 */
function nearbyText(el: Control): string {
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    const controls = node.querySelectorAll("input:not([type=hidden]), select, textarea");
    const isRadioGroup =
      isInput(el) &&
      (el.type === "radio" || el.type === "checkbox") &&
      Array.from(controls).every((c) => isInput(c) && c.name === el.name);
    if (controls.length > 1 && !isRadioGroup) return "";
    const t = textOf(node);
    if (t) return t.slice(0, 300);
  }
  return "";
}

export function describeControl(el: Control): ControlText {
  const autocomplete = (el.getAttribute("autocomplete") ?? "").toLowerCase().trim();
  const placeholder = normalize(el.getAttribute("placeholder") ?? "");
  const hints = [splitIdentifier(el.getAttribute("name") ?? ""), splitIdentifier(el.id), placeholder]
    .filter(Boolean)
    .join(" ");

  const tries: [ControlText["source"], () => string][] = [
    ["aria-labelledby", () => byIdRefs(el, "aria-labelledby")],
    ["label", () => labelElementText(el)],
    ["aria-label", () => normalize(el.getAttribute("aria-label") ?? "")],
    ["nearby", () => nearbyText(el)],
    ["placeholder", () => placeholder],
  ];
  for (const [source, get] of tries) {
    const label = get();
    if (label) return { label, source, hints, autocomplete };
  }
  return { label: "", source: "none", hints, autocomplete };
}

/** The question for a radio/checkbox group: fieldset legend, role=radiogroup label, or nearby text. */
export function groupQuestion(first: HTMLInputElement): ControlText {
  const autocomplete = "";
  const hints = splitIdentifier(first.name);
  const fieldset = first.closest("fieldset");
  const legend = fieldset?.querySelector("legend");
  if (legend) return { label: textOf(legend), source: "legend", hints, autocomplete };
  const group = first.closest("[role=radiogroup], [role=group]");
  if (group) {
    const t = byIdRefs(group, "aria-labelledby") || normalize(group.getAttribute("aria-label") ?? "");
    if (t) return { label: t, source: "aria-labelledby", hints, autocomplete };
  }
  // Climb until the container holds the whole group, then take its text minus the option labels.
  // Start above the option's own <label> so its text ("Yes") is not taken as the question.
  let node: Element | null = first.closest("label")?.parentElement ?? first.parentElement;
  for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
    const all = node.querySelectorAll("input:not([type=hidden]), select, textarea");
    const onlyGroup = Array.from(all).every((c) => isInput(c) && c.name === first.name);
    if (!onlyGroup) break;
    const clone = node.cloneNode(true) as Element;
    clone.querySelectorAll("label, input").forEach((n) => n.remove());
    const t = normalize(clone.textContent ?? "");
    if (t) return { label: t.slice(0, 300), source: "nearby", hints, autocomplete };
  }
  return { label: "", source: "none", hints, autocomplete };
}

export function optionLabel(input: HTMLInputElement): string {
  const fromLabel = labelElementText(input);
  if (fromLabel) return fromLabel;
  return normalize(input.getAttribute("aria-label") ?? input.value);
}

/**
 * Text of the section a control sits in: its fieldset legend, a labelled group,
 * or the nearest heading before it. Used to tell "Phone" in "Emergency contact"
 * apart from the applicant's own phone.
 */
export function sectionOf(el: Element): string {
  const parts: string[] = [];
  const fieldset = el.closest("fieldset");
  const legend = fieldset?.querySelector(":scope > legend");
  if (legend) parts.push(textOf(legend));
  const group = el.closest("[role=group][aria-label], section[aria-label]");
  if (group) parts.push(normalize(group.getAttribute("aria-label") ?? ""));
  // Nearest preceding heading: walk up and look at earlier siblings.
  let node: Element | null = el;
  outer: for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    let sib = node.previousElementSibling;
    for (let n = 0; sib && n < 30; n++, sib = sib.previousElementSibling) {
      if (/^H[1-6]$/.test(sib.tagName) || sib.getAttribute("role") === "heading") {
        parts.push(textOf(sib));
        break outer;
      }
      const inner = sib.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]");
      const last = inner[inner.length - 1];
      if (last) {
        parts.push(textOf(last));
        break outer;
      }
    }
  }
  return parts.filter(Boolean).join(" | ");
}
