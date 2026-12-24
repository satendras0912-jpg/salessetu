"use client";

import { useEffect, useRef, useState } from "react";
import {
  examples,
  exits,
  steps,
  simulate,
  copy,
  question,
  type Language,
} from "@/lib/voice/simulation";
import {
  respond,
  topics,
  type Project,
  type Turn,
} from "@/lib/voice/project-knowledge";
import Conversation from "./Conversation";
import ProjectDesk from "./ProjectDesk";
import "./simulator.css";

export default function Simulator({
  orgName,
  projects,
}: {
  orgName: string;
  projects: Project[];
}) {
  const [natural, setNatural] = useState(false);
  const [history, setHistory] = useState<(Turn & { at: number })[]>([]);
  const [session, setSession] = useState(0);
  const [selection, setSelection] = useState<Project[]>([]);
  const [lang, setLang] = useState<Language>("hi");
  const [answers, setAnswers] = useState<string[]>([]);
  const [example, setExample] = useState("");
  const [sound, setSound] = useState("");
  const dialog = useRef<HTMLHeadingElement>(null);
  const speaking = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (speaking.current) window.speechSynthesis.cancel();
    },
    [],
  );
  const { rows, points, band, outcome, tips, visit, answered } =
    simulate(answers);
  const index = answers.length;
  const prompt = outcome
    ? copy(outcome.close, lang)
    : question(index, lang, orgName, answers);
  function silence() {
    if (speaking.current) window.speechSynthesis.cancel();
    speaking.current = null;
    setSound("");
  }
  function change(next: string[], name = "", advance = false) {
    if (!advance) {
      setHistory((h) => (name ? [] : h.filter((t) => t.at < next.length)));
      setSelection([]);
      setSession((s) => s + 1);
    }
    silence();
    setAnswers(next);
    setExample(name);
    requestAnimationFrame(() => {
      const title = dialog.current;
      if (!title) return;
      title.focus({ preventScroll: true });
      if (
        title.getBoundingClientRect().top < 0 ||
        title.getBoundingClientRect().top > window.innerHeight * 0.5
      )
        title.scrollIntoView({ block: "start" });
    });
  }
  function listen(reply?: string) {
    if (speaking.current) {
      silence();
      return;
    }
    const voice = window.speechSynthesis
      ?.getVoices()
      .find((v) => v.localService && /^hi([-_]|$)/i.test(v.lang));
    if (!voice) {
      setSound(
        "No local Hindi voice available. Read the text or enable a Hindi voice on your device.",
      );
      return;
    }
    const text =
      reply ??
      (outcome
        ? copy(outcome.close, "hi")
        : question(index, "hi", orgName, answers));
    const speech = new SpeechSynthesisUtterance(text);
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.rate = 0.94;
    speaking.current = speech;
    const finish = (event: SpeechSynthesisEvent) => {
      if (speaking.current === speech) {
        speaking.current = null;
        setSound(
          event.type === "error"
            ? "Playback unavailable. Continue in text."
            : "",
        );
      }
    };
    speech.onend = finish;
    speech.onerror = finish;
    setSound("Playing");
    window.speechSynthesis.speak(speech);
  }
  // Only the enrolled Kavyarpit owner receives the practice catalog.
  if (natural && projects.length > 0)
    return (
      <Conversation
        orgName={orgName}
        projects={projects}
        initialLang={lang}
        onGuided={() => setNatural(false)}
      />
    );
  return (
    <section className="ss-sim" aria-label="AI calling practice">
      <header>
        <div>
          <small>SALESSETU &nbsp; / &nbsp; {orgName}</small>
          <h1>AI Calling Simulator</h1>
          <p>Play the buyer. No calls, messages or CRM changes.</p>
        </div>
        <div className="ss-mode">● &nbsp; Practice only</div>
      </header>
      <div className="ss-toolbar">
        <div className="ss-toggle">
          {(["hi", "mix"] as const).map((l) => (
            <button
              key={l}
              aria-pressed={l === lang}
              onClick={() => {
                silence();
                setLang(l);
              }}
            >
              {l === "hi" ? "हिन्दी" : "Hinglish"}
            </button>
          ))}
        </div>
        {projects.length > 0 && (
          <button
            onClick={() => {
              silence();
              setNatural(true);
            }}
          >
            Natural conversation →
          </button>
        )}
        <label>
          Load example{" "}
          <select
            value={example}
            onChange={(e) => {
              const run = examples.find((s) => s.name === e.target.value);
              change(run?.answers ?? [], run?.name);
            }}
          >
            <option value="">Your conversation</option>
            {examples.map((e) => (
              <option key={e.name}>{e.name}</option>
            ))}
          </select>
        </label>
        <button onClick={() => change([])}>↻ Start over</button>
      </div>
      <div className="ss-grid">
        <div className="ss-panel">
          <div className="ss-top">
            <span>
              {outcome
                ? "End of practice"
                : `Question ${index + 1} of 7 · ${steps[index].title}`}
            </span>
            <button
              disabled={!index}
              onClick={() => change(answers.slice(0, -1))}
            >
              ← Back
            </button>
          </div>
          <div aria-hidden className="ss-bars">
            {steps.map((s, i) => (
              <i
                key={s.title}
                className={
                  i < index ? "done" : i === index && !outcome ? "now" : ""
                }
              />
            ))}
          </div>
          <div className="ss-speaker">
            <strong aria-hidden>S</strong>
            <b>
              Siya <small>Sales Assistant</small>
            </b>
            <button onClick={() => listen()}>
              {sound === "Playing" ? "■ Stop" : "▷ Listen in Hindi"}
            </button>
          </div>
          {sound && sound !== "Playing" && <p role="status">{sound}</p>}
          <h2
            ref={dialog}
            tabIndex={-1}
            lang={lang === "hi" ? "hi" : "hi-Latn"}
          >
            {prompt}
          </h2>
          {!outcome ? (
            <>
              {projects.length > 0 && answers[0] === "confirmed" && (
                <ProjectDesk
                  key={session + "-" + index}
                  catalog={projects}
                  selection={selection}
                  onSelection={setSelection}
                  lang={lang}
                  preferred={
                    answers[4]?.endsWith("_bhk")
                      ? Number(answers[4][0])
                      : undefined
                  }
                  onExit={(key) => change([...answers, key], "", true)}
                  onTurn={(turn) =>
                    setHistory((h) => [...h.slice(-19), { ...turn, at: index }])
                  }
                  listen={listen}
                  silence={silence}
                  playing={sound === "Playing"}
                />
              )}
              {!!projects.length && !index && (
                <p>
                  Confirm the enquiry to unlock Siya’s project Q&amp;A and
                  comparison.
                </p>
              )}
              <h3>Choose the buyer’s reply</h3>
              <div className="ss-options">
                {steps[index].options.map((c) => (
                  <button
                    key={c.key}
                    onClick={() => change([...answers, c.key], "", true)}
                  >
                    {copy(c.label, lang)}
                  </button>
                ))}
              </div>
              <h3>Interrupt or end the call</h3>
              <div className="ss-options ss-end">
                {exits.map((c) => (
                  <button
                    key={c.key}
                    onClick={() => change([...answers, c.key], "", true)}
                  >
                    {copy(c.label, lang)}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div aria-live="polite" className="ss-report">
              <small>
                {band} · {points}/100 · NEXT STEP
              </small>
              <h3>{outcome.label}</h3>
              <p>{outcome.next}</p>
              <h4>Script coaching</h4>
              <ul>
                {tips.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <button onClick={() => change([])}>Practise again →</button>
            </div>
          )}
        </div>
        <aside className="ss-panel">
          <div className="ss-top">
            <h3>Practice score</h3>
            <span className="ss-badge">{band}</span>
          </div>
          <div className="ss-figure">
            {points}
            <small> / 100</small>
          </div>
          <div className="ss-meter">
            <div style={{ width: points + "%" }} />
          </div>
          <p>Cold 0–44 &nbsp; · &nbsp; Warm 45–74 &nbsp; · &nbsp; Hot 75+</p>
          <div className="ss-list">
            {steps.map((s, i) => (
              <div key={s.title}>
                <span>{s.title}</span>
                <b>{rows[i] ? copy(rows[i].label, lang) : "—"}</b>
                <strong>{rows[i] ? "+" + rows[i].points : ""}</strong>
              </div>
            ))}
          </div>
          <div className="ss-notes">
            <h4>{outcome ? "Conversation checks" : "How to practise"}</h4>
            {outcome ? (
              <>
                <p>
                  {answered}/7 answers scored ·{" "}
                  {visit ? "Visit interest only" : "No visit requested"}
                </p>
                <p>
                  Identity disclosed ·{" "}
                  {answers[0] === "confirmed"
                    ? "Opening consent confirmed"
                    : "Stopped at opening"}
                </p>
                <p>Contact preference takes priority over points.</p>
              </>
            ) : (
              <p>
                Choose a reply at each step or load a complete example. You can
                revise any reply in the transcript.
              </p>
            )}
          </div>
        </aside>
      </div>
      {index > 0 && (
        <details key={index} open={!!outcome} className="ss-panel">
          <summary>
            Conversation transcript · {index}{" "}
            {index === 1 ? "reply" : "replies"}
          </summary>
          {rows.map((r, i) => (
            <div className="ss-turn" key={steps[i].title}>
              <small>
                0{i + 1} &nbsp; / &nbsp; {steps[i].title}
              </small>
              <p>{question(i, lang, orgName, answers)}</p>
              <button onClick={() => change(answers.slice(0, i))}>
                Edit reply {i + 1}
              </button>
              <b>{copy(r.label, lang)}</b>
            </div>
          ))}
          {history.length > 0 && (
            <h4>Project questions · Last 20 · Unscored</h4>
          )}
          {history.map((t, i) => (
            <div key={i} className="ss-turn">
              <small>
                Q{t.at + 1} · {topics[t.topic][lang === "hi" ? 0 : 1]} ·{" "}
                {t.projects.map((p) => p.name).join(" / ")}
              </small>
              <p>{respond(t, lang)}</p>
            </div>
          ))}
          {outcome && (
            <div className="ss-turn">
              <small>SIYA &nbsp; / &nbsp; {outcome.label}</small>
              <p>{prompt}</p>
            </div>
          )}
        </details>
      )}
      <footer>
        Rule-based rehearsal · Fixed seven-question practice profile v1 ·
        Optional on-device Hindi audio. No microphone, external AI, calls,
        messages, bookings or CRM changes. Sessions clear on reload.
      </footer>
    </section>
  );
}
