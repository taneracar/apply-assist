import { useEffect, useMemo, useState } from "react";
import type { PageBridge } from "../core/bridge.ts";
import type { FillReport } from "../core/fill.ts";
import { guessCompany, markSubmitted, recordFill, toCsv, canonicalUrl, type LogEntry } from "../core/log.ts";
import { FIELD_LABELS, PROFILE_KEYS, validateProfile, type Profile, type ProfileKey } from "../core/profile.ts";
import type { ScanResult, ScannedField } from "../core/scan.ts";
import type { Store } from "./storage.ts";

type Tab = "fill" | "profile" | "log";

export function App({ bridge, store, now = () => new Date() }: { bridge: PageBridge | null; store: Store; now?: () => Date }) {
  const [tab, setTab] = useState<Tab>("fill");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);

  useEffect(() => {
    void store.loadProfile().then(setProfile);
    void store.loadLog().then(setLog);
  }, [store]);

  const updateLog = async (next: LogEntry[]) => {
    setLog(next);
    await store.saveLog(next);
  };

  if (!profile) return <main className="app">Loading…</main>;
  const empty = Object.keys(profile.fields).length === 0;

  return (
    <main className="app">
      <header>
        <h1>Apply Assist</h1>
        <nav role="tablist" aria-label="Sections">
          {(["fill", "profile", "log"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
              {t === "fill" ? "Fill" : t === "profile" ? "Profile" : `Log (${log.length})`}
            </button>
          ))}
        </nav>
      </header>
      {tab === "fill" &&
        (empty ? (
          <section className="empty">
            <p>Your profile is empty. Add your details once and they stay on this device.</p>
            <button className="primary" onClick={() => setTab("profile")}>
              Set up profile
            </button>
          </section>
        ) : (
          <FillPanel bridge={bridge} profile={profile} log={log} onLog={updateLog} now={now} />
        ))}
      {tab === "profile" && (
        <ProfilePanel
          profile={profile}
          onSave={async (p) => {
            setProfile(p);
            await store.saveProfile(p);
          }}
        />
      )}
      {tab === "log" && <LogPanel log={log} onLog={updateLog} now={now} />}
    </main>
  );
}

const GROUPS: { title: string; match: (f: ScannedField) => boolean; hint?: string }[] = [
  { title: "Will fill", match: (f) => f.status === "ready" },
  { title: "Suggestions", match: (f) => f.status === "suggested", hint: "Generic wording, so not ticked. Tick the ones that are right." },
  { title: "Needs you", match: (f) => ["blocked", "manual", "no-value", "no-option"].includes(f.status) || (f.status === "unknown" && f.required) },
  { title: "Already answered", match: (f) => f.status === "has-value" },
];

function FillPanel({ bridge, profile, log, onLog, now }: { bridge: PageBridge | null; profile: Profile; log: LogEntry[]; onLog: (l: LogEntry[]) => Promise<void>; now: () => Date }) {
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [report, setReport] = useState<FillReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doScan = () =>
    run(async () => {
      if (!bridge) throw new Error("This page cannot be read (browser pages and the Chrome Web Store are off limits).");
      const s = await bridge.scan(profile);
      setScan(s);
      setReport(null);
      setPicked(new Set(s.fields.filter((f) => f.status === "ready").map((f) => f.ref)));
    });

  const doFill = () =>
    run(async () => {
      if (!bridge || !scan) return;
      const r = await bridge.fill(profile, [...picked]);
      setReport(r);
      if (r.filled.length) {
        await onLog(recordFill(log, { url: scan.url, title: scan.title, company: guessCompany(scan.url, scan.title), filledAt: now().toISOString(), fieldsFilled: r.filled.length }));
      }
      setScan(await bridge.scan(profile));
      setPicked(new Set());
    });

  const doUndo = () =>
    run(async () => {
      if (!bridge) return;
      const n = await bridge.undo();
      setReport(null);
      setScan(await bridge.scan(profile));
      setError(n ? "" : "Nothing to undo.");
    });

  const entry = scan ? log.find((e) => e.url === canonicalUrl(scan.url)) : undefined;

  return (
    <section>
      <p className="note">Apply Assist fills answers. It never submits, never uploads files, and never sends your data anywhere. Check every answer before you submit.</p>
      <button className="primary" onClick={doScan} disabled={busy}>
        {scan ? "Scan again" : "Scan this page"}
      </button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {report && (
        <div role="status" className="report">
          Filled {report.filled.length} field{report.filled.length === 1 ? "" : "s"}
          {report.skipped.length ? `, skipped ${report.skipped.length}` : ""}.{" "}
          <button onClick={doUndo} disabled={busy}>
            Undo
          </button>
          {report.skipped.map((s) => (
            <div key={s.ref} className="muted">
              {s.label}: {s.why}
            </div>
          ))}
        </div>
      )}
      {scan && scan.fields.length === 0 && <p>No form fields found on this page.</p>}
      {scan && !!scan.unreachedFrames && (
        <p className="note" role="note">
          {scan.unreachedFrames} embedded frame{scan.unreachedFrames === 1 ? "" : "s"} from another site could not be read. If the form is inside one, open the form in its own tab.
        </p>
      )}
      {scan &&
        GROUPS.map((g) => {
          const items = scan.fields.filter(g.match);
          if (!items.length) return null;
          const fillable = g.title === "Will fill" || g.title === "Suggestions";
          return (
            <fieldset key={g.title} className="group">
              <legend>
                {g.title} ({items.length})
              </legend>
              {g.hint && <p className="muted">{g.hint}</p>}
              <ul>
                {items.map((f) => (
                  <li key={f.ref}>
                    {fillable ? (
                      <label>
                        <input
                          type="checkbox"
                          checked={picked.has(f.ref)}
                          onChange={(e) => {
                            const next = new Set(picked);
                            if (e.target.checked) next.add(f.ref);
                            else next.delete(f.ref);
                            setPicked(next);
                          }}
                        />
                        <span className="q">{f.label}</span>
                        <span className="a">{f.proposed}</span>
                      </label>
                    ) : (
                      <>
                        <span className="q">
                          {f.label}
                          {f.required && <abbr title="required"> *</abbr>}
                        </span>
                        {f.note && <span className="muted">{f.note}</span>}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </fieldset>
          );
        })}
      {scan && (
        <div className="actions">
          <button className="primary" onClick={doFill} disabled={busy || picked.size === 0}>
            Fill {picked.size} field{picked.size === 1 ? "" : "s"}
          </button>
          {entry && !entry.submittedAt && (
            <button onClick={() => onLog(markSubmitted(log, scan.url, now().toISOString()))}>I submitted it</button>
          )}
          {entry?.submittedAt && <span className="muted">Marked submitted.</span>}
        </div>
      )}
    </section>
  );
}

function ProfilePanel({ profile, onSave }: { profile: Profile; onSave: (p: Profile) => Promise<void> }) {
  const [draft, setDraft] = useState<Profile>(profile);
  const [saved, setSaved] = useState(false);
  const problems = useMemo(() => validateProfile(draft), [draft]);

  const setField = (k: ProfileKey, v: string) => {
    setSaved(false);
    setDraft({ ...draft, fields: { ...draft.fields, [k]: v } });
  };

  return (
    <form
      className="profile"
      onSubmit={async (e) => {
        e.preventDefault();
        if (problems.length) return;
        const clean: Profile = {
          fields: Object.fromEntries(Object.entries(draft.fields).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v!.trim()])),
          answers: draft.answers.filter((a) => a.match.trim() && a.answer.trim()),
        };
        await onSave(clean);
        setDraft(clean);
        setSaved(true);
      }}
    >
      {PROFILE_KEYS.map((k) => {
        const problem = problems.find((p) => p.key === k);
        return (
          <div key={k} className="field">
            <label htmlFor={`p-${k}`}>{FIELD_LABELS[k]}</label>
            <input id={`p-${k}`} value={draft.fields[k] ?? ""} onChange={(e) => setField(k, e.target.value)} aria-invalid={!!problem} aria-describedby={problem ? `err-${k}` : undefined} />
            {problem && (
              <span id={`err-${k}`} className="error">
                {problem.message}
              </span>
            )}
          </div>
        );
      })}
      <fieldset>
        <legend>Saved answers</legend>
        <p className="muted">For other questions. If the question contains this text, the answer is offered. Self-identification, pay and legal questions are never filled.</p>
        {draft.answers.map((a, i) => (
          <div key={i} className="answer">
            <input aria-label={`Question text ${i + 1}`} placeholder="question contains…" value={a.match} onChange={(e) => setDraft({ ...draft, answers: draft.answers.map((x, j) => (j === i ? { ...x, match: e.target.value } : x)) })} />
            <textarea aria-label={`Answer ${i + 1}`} value={a.answer} onChange={(e) => setDraft({ ...draft, answers: draft.answers.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} />
            <button type="button" onClick={() => setDraft({ ...draft, answers: draft.answers.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setDraft({ ...draft, answers: [...draft.answers, { match: "", answer: "" }] })}>
          Add saved answer
        </button>
      </fieldset>
      {problems.filter((p) => p.key === "answers").map((p) => (
        <p key={p.message} className="error">
          {p.message}
        </p>
      ))}
      <div className="actions">
        <button className="primary" type="submit" disabled={problems.length > 0}>
          Save profile
        </button>
        {saved && <span role="status">Saved on this device.</span>}
      </div>
    </form>
  );
}

function LogPanel({ log, onLog, now }: { log: LogEntry[]; onLog: (l: LogEntry[]) => Promise<void>; now: () => Date }) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(log)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `applications-${now().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (!log.length) return <p className="empty">No applications yet. Fill a form and it shows up here.</p>;
  return (
    <section>
      <ul className="log">
        {log.map((e) => (
          <li key={e.url}>
            <strong>{e.company || new URL(e.url).hostname}</strong> <span className="muted">{e.title}</span>
            <div className="muted">
              Filled {e.filledAt.slice(0, 10)} · {e.fieldsFilled} fields · {e.submittedAt ? `submitted ${e.submittedAt.slice(0, 10)}` : "not marked submitted"}
            </div>
            {!e.submittedAt && <button onClick={() => onLog(markSubmitted(log, e.url, now().toISOString()))}>Mark submitted</button>}
            <button onClick={() => onLog(log.filter((x) => x.url !== e.url))}>Remove</button>
          </li>
        ))}
      </ul>
      <button className="primary" onClick={download}>
        Export CSV
      </button>
    </section>
  );
}
