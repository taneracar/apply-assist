import type { LogEntry } from "../core/log.ts";
import { parseProfile, type Profile } from "../core/profile.ts";

export interface Store {
  loadProfile(): Promise<Profile>;
  saveProfile(p: Profile): Promise<void>;
  loadLog(): Promise<LogEntry[]>;
  saveLog(log: LogEntry[]): Promise<void>;
}

/** chrome.storage.local: stays on this device, is not synced to the Google account. */
export const chromeStore: Store = {
  async loadProfile() {
    const { profile } = await chrome.storage.local.get("profile");
    return parseProfile(profile);
  },
  async saveProfile(p) {
    await chrome.storage.local.set({ profile: p });
  },
  async loadLog() {
    const { log } = await chrome.storage.local.get("log");
    return Array.isArray(log) ? (log as LogEntry[]) : [];
  },
  async saveLog(log) {
    await chrome.storage.local.set({ log });
  },
};

/** Dev harness only: localStorage in the same page. */
export function memoryStore(initial?: Profile): Store {
  const read = (k: string) => {
    const raw = localStorage.getItem(`apply-assist:${k}`);
    return raw ? JSON.parse(raw) : undefined;
  };
  const write = (k: string, v: unknown) => localStorage.setItem(`apply-assist:${k}`, JSON.stringify(v));
  return {
    loadProfile: async () => parseProfile(read("profile") ?? initial),
    saveProfile: async (p) => write("profile", p),
    loadLog: async () => read("log") ?? [],
    saveLog: async (l) => write("log", l),
  };
}
