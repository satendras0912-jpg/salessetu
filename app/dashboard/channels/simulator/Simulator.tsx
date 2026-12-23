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
import "./simulator.css";

export default function Simulator({ orgName }: { orgName: string }) {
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
  function change(next: string[], name = "") {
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
  function listen() {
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
    const text = outcome
      ? copy(outcome.close, "hi")
      : question(index, "hi", orgName, answers);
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
              Siya <small>AI assistant</small>
            </b>
            <button onClick={listen}>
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
              <h3>Choose the buyer’s reply</h3>
              <div className="ss-options">
                {steps[index].options.map((c) => (
                  <button
                    key={c.key}
                    onClick={() => change([...answers, c.key])}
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
                    onClick={() => change([...answers, c.key])}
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
