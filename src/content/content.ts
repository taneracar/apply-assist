/**
 * Injected into the page (and its frames) by the popup with
 * chrome.scripting.executeScript, only after the user opens the popup.
 * It exposes one function on the isolated-world global; the page's own
 * scripts cannot see it. It holds no data: the popup sends the profile with
 * every request, and nothing here writes to storage or the network.
 */
import { handle, type Request, type Response } from "../core/bridge.ts";

declare global {
  // eslint-disable-next-line no-var
  var __applyAssist: { handle(req: Request): Response } | undefined;
}

globalThis.__applyAssist ??= { handle: (req) => handle(document, req) };
