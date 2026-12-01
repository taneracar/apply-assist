import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { chromeBridge } from "./chromeBridge.ts";
import { chromeStore } from "./storage.ts";

/**
 * Which tab to work on: the active one. `?tab=<id>` exists only so the
 * end-to-end tests can open this page in its own tab and point it at the form.
 */
async function targetTab(): Promise<number | null> {
  const fromQuery = Number(new URLSearchParams(location.search).get("tab"));
  if (fromQuery) return fromQuery;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) return null;
  return tab.id;
}

const tabId = await targetTab();
createRoot(document.getElementById("root")!).render(<App bridge={tabId ? chromeBridge(tabId) : null} store={chromeStore} />);
