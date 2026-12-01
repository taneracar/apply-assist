/**
 * PageBridge for the real extension: runs the injected handler in every frame
 * of the tab. Application forms are often an iframe (a Greenhouse board embedded
 * on a company site), so refs are prefixed with the frame id.
 */
import type { PageBridge, Request, Response } from "../core/bridge.ts";
import type { FillReport } from "../core/fill.ts";
import type { ScanResult } from "../core/scan.ts";

async function runInFrames(tabId: number, req: Request, frameIds?: number[]): Promise<{ frameId: number; res: Response }[]> {
  const target = frameIds ? { tabId, frameIds } : { tabId, allFrames: true };
  await chrome.scripting.executeScript({ target, files: ["content.js"] });
  const results = await chrome.scripting.executeScript({
    target,
    func: (r: Request) => globalThis.__applyAssist?.handle(r) ?? { ok: false, error: "not injected" },
    args: [req],
  });
  return results.map((r) => ({ frameId: r.frameId, res: r.result as Response }));
}

function splitRef(ref: string): [number, string] {
  const i = ref.indexOf(":");
  return [Number(ref.slice(0, i)), ref.slice(i + 1)];
}

export function chromeBridge(tabId: number): PageBridge {
  return {
    async scan(profile) {
      const frames = await runInFrames(tabId, { type: "apply-assist/scan", profile });
      const top = frames.find((f) => f.frameId === 0);
      const merged: ScanResult = { url: "", title: "", fields: [], frames: 0 };
      let reached = 0;
      for (const { frameId, res } of frames) {
        if (!res?.ok || !("scan" in res)) continue;
        reached++;
        merged.frames += res.scan.frames;
        if (frameId === 0 || !merged.url) {
          merged.url = res.scan.url;
          merged.title = res.scan.title;
        }
        merged.fields.push(...res.scan.fields.map((f) => ({ ...f, ref: `${frameId}:${f.ref}` })));
      }
      if (top?.res && top.res.ok && "scan" in top.res) {
        merged.url = top.res.scan.url;
        merged.title = top.res.scan.title;
      }
      // Chrome silently skips frames from sites we have no permission for.
      merged.unreachedFrames = Math.max(0, 1 + merged.frames - reached);
      return merged;
    },
    async fill(profile, refs) {
      const byFrame = new Map<number, string[]>();
      for (const ref of refs) {
        const [frame, local] = splitRef(ref);
        byFrame.set(frame, [...(byFrame.get(frame) ?? []), local]);
      }
      const report: FillReport = { filled: [], skipped: [] };
      for (const [frameId, local] of byFrame) {
        const [r] = await runInFrames(tabId, { type: "apply-assist/fill", profile, refs: local }, [frameId]);
        if (!r?.res?.ok || !("fill" in r.res)) throw new Error(r?.res && !r.res.ok ? r.res.error : "Fill failed");
        const prefix = <T extends { ref: string }>(x: T): T => ({ ...x, ref: `${frameId}:${x.ref}` });
        report.filled.push(...r.res.fill.filled.map(prefix));
        report.skipped.push(...r.res.fill.skipped.map(prefix));
      }
      return report;
    },
    async undo() {
      const frames = await runInFrames(tabId, { type: "apply-assist/undo" });
      return frames.reduce((n, f) => n + (f.res?.ok && "undone" in f.res ? f.res.undone : 0), 0);
    },
  };
}
