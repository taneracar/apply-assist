/**
 * The popup talks to the page through this interface. In the extension it is
 * chrome.tabs.sendMessage to the content script; in the dev harness and tests
 * it calls the same functions directly on a document.
 */
import { fillPage, undoLastFill, type FillReport } from "./fill.ts";
import type { Profile } from "./profile.ts";
import { scanPage, type ScanResult } from "./scan.ts";

export type Request =
  | { type: "apply-assist/scan"; profile: Profile }
  | { type: "apply-assist/fill"; profile: Profile; refs: string[] }
  | { type: "apply-assist/undo" };

export type Response =
  | { ok: true; scan: ScanResult }
  | { ok: true; fill: FillReport }
  | { ok: true; undone: number }
  | { ok: false; error: string };

export interface PageBridge {
  scan(profile: Profile): Promise<ScanResult>;
  fill(profile: Profile, refs: string[]): Promise<FillReport>;
  undo(): Promise<number>;
}

export function isRequest(msg: unknown): msg is Request {
  return !!msg && typeof msg === "object" && typeof (msg as { type?: unknown }).type === "string" && (msg as { type: string }).type.startsWith("apply-assist/");
}

/** Runs one request against a document. Used by the content script and by the harness. */
export function handle(doc: Document, req: Request): Response {
  try {
    switch (req.type) {
      case "apply-assist/scan":
        return { ok: true, scan: scanPage(doc, req.profile) };
      case "apply-assist/fill":
        return { ok: true, fill: fillPage(doc, req.profile, req.refs) };
      case "apply-assist/undo":
        return { ok: true, undone: undoLastFill(doc) };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function directBridge(doc: Document): PageBridge {
  const call = (req: Request) => {
    const res = handle(doc, req);
    if (!res.ok) return Promise.reject(new Error(res.error));
    return Promise.resolve(res);
  };
  return {
    scan: async (profile) => ((await call({ type: "apply-assist/scan", profile })) as { scan: ScanResult }).scan,
    fill: async (profile, refs) => ((await call({ type: "apply-assist/fill", profile, refs })) as { fill: FillReport }).fill,
    undo: async () => ((await call({ type: "apply-assist/undo" })) as { undone: number }).undone,
  };
}
