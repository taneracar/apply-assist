import "../src/popup/popup.css";
import { createRoot } from "react-dom/client";
import { directBridge } from "../src/core/bridge.ts";
import { App } from "../src/popup/App.tsx";
import { memoryStore } from "../src/popup/storage.ts";

/** Made-up demo applicant, used only when localStorage has no profile yet. */
const DEMO = {
  fields: {
    firstName: "Alex", lastName: "Rivera", email: "alex.rivera@example.com", phone: "(714) 555-0142",
    addressLine1: "100 Example St", city: "Costa Mesa", state: "CA", postalCode: "92626", country: "United States",
    linkedin: "https://www.linkedin.com/in/example", workAuthorized: "Yes", needsSponsorship: "No",
  },
  answers: [],
};

const frame = document.getElementById("page") as HTMLIFrameElement;
const bridge = {
  scan: (p: Parameters<ReturnType<typeof directBridge>["scan"]>[0]) => directBridge(frame.contentDocument!).scan(p),
  fill: (p: Parameters<ReturnType<typeof directBridge>["fill"]>[0], r: string[]) => directBridge(frame.contentDocument!).fill(p, r),
  undo: () => directBridge(frame.contentDocument!).undo(),
};
createRoot(document.getElementById("root")!).render(<App bridge={bridge} store={memoryStore(DEMO)} />);
