"use client";
import { useState, useRef, useEffect } from "react";
import {
  converse,
  start,
  shortlist,
  type Exchange,
  type Profile,
} from "@/lib/voice/conversation";
import { question, type Language } from "@/lib/voice/simulation";
import type { Project } from "@/lib/voice/project-knowledge";
import {
  HindiPractice,
  checkHindi,
  spokenUnits,
  type VoiceState,
} from "@/lib/voice/hindi-practice";
import "./conversation.css";

const voiceHints: Record<VoiceState, string> = {
  idle: "एक बार में एक जवाब बोलें। सिर्फ़ काल्पनिक जानकारी दें।",
  checking: "डिवाइस पर हिन्दी की सुविधा जाँच रही हूँ…",
  speaking: "सिया बोल रही है। बीच में बोलने के लिए नीचे दबाएँ।",
  listening: "अब बोलिए। एक जवाब के बाद माइक बंद हो जाएगा।",
  noMic:
    "इस ब्राउज़र में डिवाइस पर हिन्दी पहचान उपलब्ध नहीं है। टाइप करके अभ्यास करें।",
  noVoice: "डिवाइस की हिन्दी आवाज़ उपलब्ध नहीं है। सिया का जवाब ऊपर पढ़ें।",
  blocked: "माइक की अनुमति या डिवाइस उपलब्ध नहीं है। आप टाइप कर सकते हैं।",
  pack: "इस डिवाइस पर हिन्दी का ऑफलाइन भाषा पैक तैयार नहीं है। अभी टाइप करें।",
  retry: "आवाज़ स्पष्ट नहीं मिली। फिर कोशिश करें या टाइप करें।",
  tooLong: "जवाब लंबा है। कृपया एक बार में एक बात बोलें।",
};

const fields: [keyof Profile, string][] = [
  ["budget", "Budget"],
  ["purpose", "Purpose"],
  ["area", "Location"],
  ["excluded", "Avoid"],
  ["commute", "Commute to"],
  ["beds", "Bedrooms"],
  ["timeline", "Timeline"],
  ["finance", "Funding"],
  ["concern", "Concern"],
  ["when", "Preferred visit"],
];
export default function Conversation({
  projects,
  orgName,
  initialLang,
  onGuided,
  examples = [],
}: {
  projects: Project[];
  orgName: string;
  initialLang: Language;
  onGuided?: () => void;
  examples?: { name: string; lines: string[] }[];
}) {
  const [lang, setLang] = useState(initialLang);
  const [history, setHistory] = useState<(Exchange & { hindi: string })[]>([]);
  const [draft, setDraft] = useState("");
  const [caseId, setCase] = useState("");
  const chat = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [capability, setCapability] = useState("");
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const voice = useRef<HindiPractice | null>(null);
  useEffect(() => {
    const player = new HindiPractice(window, setVoiceState);
    voice.current = player;
    const quiet = () => player.stop();
    const visibility = () => {
      if (document.hidden) quiet();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", quiet);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", quiet);
      player.stop("idle", true);
      voice.current = null;
    };
  }, []);
  if (!projects.length) return null;
  const current = history[history.length - 1]?.state ?? start;
  const p = current.profile;
  const hi = lang === "hi";
  const active = examples.find((x) => x.name === caseId);
  const options =
    current.confirmed && !current.closed && (p.area || p.beds || p.excluded)
      ? shortlist(p, projects)
      : [];
  function scroll(focus = true) {
    requestAnimationFrame(() => {
      if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
      if (focus) input.current?.focus({ preventScroll: true });
    });
  }
  function reset(name = "") {
    voice.current?.stop();
    setHistory([]);
    setCase(name);
    setDraft("");
    scroll();
  }
  function submit(value: string, spoken = false) {
    if (!value.trim() || current.closed || value.length > 360) return;
    voice.current?.stop();
    const turn = converse(
      current,
      spoken ? spokenUnits(value) : value,
      lang,
      projects,
    );
    if (spoken && turn.buyer === spokenUnits(value)) turn.buyer = value.trim();
    const hindi =
      lang === "hi"
        ? turn.reply
        : converse(current, value, "hi", projects).reply;
    setHistory([...history.slice(-29), { ...turn, hindi }]);
    setDraft("");
    scroll(!spoken);
    if (spoken && !turn.state.closed) voice.current?.speak(turn.reply);
  }
  const busy = voiceState === "checking" || voiceState === "listening";
  const hints = current.confirmed
    ? hi
      ? [
          "कीमत ज़्यादा है, महंगा लगता है",
          "वेव सिटी दूर है",
          "Calisto vs Divine 3 BHK",
          "परिवार से बात करनी है",
          "सलाहकार से बात करनी है",
        ]
      : [
          "Price bahut mehnga hai",
          "Wave City door hai",
          "Calisto vs Divine 3 BHK",
          "Family se poochna hai",
          "Advisor se baat karni hai",
        ]
    : hi
      ? [
          "हाँ, मेरा बजट डेढ़ करोड़ है",
          "जी, अभी बात कर सकते हैं",
          "अभी व्यस्त हूँ",
        ]
      : [
          "Haan, budget 1.5 Cr hai",
          "Yes, abhi baat kar sakte hain",
          "Abhi busy hoon",
        ];
  const next = active?.lines[history.length];
  return (
    <section
      className="ss-sim ss-free"
      aria-label="Natural conversation practice"
    >
      <header>
        <div>
          <small>SALESSETU　 /　 {orgName}</small>
          <h1>Siya · Natural conversation</h1>
          <p>Play the buyer. Use fictional details only.</p>
        </div>
        <span className="ss-mode">●　Practice only</span>
      </header>
      <div className="ss-toolbar">
        <div className="ss-toggle">
          {(["hi", "mix"] as const).map((l) => (
            <button
              key={l}
              aria-pressed={lang === l}
              onClick={() => {
                voice.current?.stop();
                setLang(l);
              }}
            >
              {l === "hi" ? "हिन्दी" : "Hinglish"}
            </button>
          ))}
        </div>
        {examples.length > 0 && (
          <label>
            Practice case
            <select value={caseId} onChange={(e) => reset(e.target.value)}>
              <option value="">Free practice</option>
              {examples.map((item, i) => (
                <option key={item.name} value={item.name}>
                  {i + 1}. {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {onGuided && <button onClick={onGuided}>← Guided practice</button>}
        <button onClick={() => reset()}>↻ Start over</button>
      </div>
      <div className="ss-grid">
        <div className="ss-panel">
          <div className="ss-speaker">
            <strong aria-hidden>S</strong>
            <b>
              Siya <small>Sales Assistant</small>
            </b>
            <span>
              {current.closed
                ? "Ended"
                : current.confirmed
                  ? "Enquiry confirmed"
                  : "Opening"}
            </span>
          </div>
          <div
            className="ss-log"
            ref={chat}
            role="log"
            aria-label="Conversation transcript"
            tabIndex={0}
          >
            {history.length < 30 && <p>{question(0, lang, orgName, [])}</p>}
            {history.map((t, i) => (
              <div key={i}>
                <p className="ss-buyer">
                  <small>BUYER</small>
                  {t.buyer}
                </p>
                <p>
                  <small>SIYA</small>
                  {t.reply}
                </p>
              </div>
            ))}
          </div>
          {current.closed ? (
            <div className="ss-report">
              <h3>{current.closed}</h3>
              <p>No action taken outside practice.</p>
              <button onClick={() => reset(caseId)}>Practise again</button>
            </div>
          ) : (
            <>
              {hi && (
                <div
                  className="ss-voice"
                  aria-label="Hindi voice practice"
                  role="group"
                >
                  <div className="ss-top">
                    <strong>हिन्दी आवाज़</strong>
                    <small>ON DEVICE</small>
                  </div>
                  <p role="status">{voiceHints[voiceState]}</p>
                  <div className="ss-voice-actions">
                    <button
                      type="button"
                      disabled={!!draft.trim() && !busy}
                      onClick={() => {
                        if (busy) {
                          voice.current?.stop();
                          return;
                        }
                        void voice.current?.listen((text) =>
                          submit(text, true),
                        );
                      }}
                    >
                      {busy
                        ? "माइक रोकें"
                        : voiceState === "speaking"
                          ? "सिया को रोककर बोलें"
                          : "माइक से बोलें"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (voiceState === "speaking") {
                          voice.current?.stop();
                          return;
                        }
                        voice.current?.speak(
                          history[history.length - 1]?.hindi ??
                            question(0, "hi", orgName, []),
                        );
                      }}
                    >
                      {voiceState === "speaking"
                        ? "आवाज़ रोकें"
                        : "सिया को सुनें"}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      voiceState === "speaking" ||
                      capability === "जाँच जारी है…"
                    }
                    onClick={async () => {
                      setCapability("जाँच जारी है…");
                      setCapability(await checkHindi(window));
                    }}
                  >
                    बिना माइक खोले हिन्दी सुविधा जाँचें
                  </button>
                  <p aria-live="polite">{capability}</p>
                  <p>
                    {draft.trim()
                      ? "माइक के लिए पहले लिखा हुआ जवाब पूरा करें या मिटाएँ।"
                      : "माइक सिर्फ़ बटन दबाने पर खुलेगा। ऑडियो सेव नहीं होगा।"}
                  </p>
                </div>
              )}
              {active ? (
                <div className="ss-picks">
                  {next ? (
                    <button onClick={() => submit(next)}>
                      Next buyer reply　·　{next}
                    </button>
                  ) : (
                    <span>Case complete · Continue in your own words</span>
                  )}
                </div>
              ) : (
                <div className="ss-picks">
                  {hints.map((h) => (
                    <button key={h} onClick={() => submit(h)}>
                      {h}
                    </button>
                  ))}
                </div>
              )}
              <form
                autoComplete="off"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(draft);
                }}
              >
                <textarea
                  ref={input}
                  rows={2}
                  maxLength={360}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Buyer reply"
                  placeholder={
                    hi ? "ग्राहक की तरह अपना जवाब लिखें…" : "Type as the buyer…"
                  }
                  value={draft}
                  onChange={(e) => {
                    voice.current?.stop();
                    setDraft(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      submit(draft);
                    }
                  }}
                />
                <button type="submit" disabled={!draft.trim()}>
                  {hi ? "जवाब दें" : "Reply"} →
                </button>
              </form>
              <div className="ss-top">
                <button
                  onClick={() =>
                    submit(hi ? "दोबारा संपर्क मत करें" : "Do not contact me")
                  }
                >
                  {hi ? "संपर्क रोकें" : "Do not contact"}
                </button>
                <span>{draft.length} / 360</span>
              </div>
            </>
          )}
        </div>
        <aside className="ss-panel">
          <small>BUYER SUMMARY</small>
          <h3>{current.next}</h3>
          <dl>
            {fields.map(([k, label]) =>
              p[k] !== undefined ? (
                <div key={k}>
                  <dt>{label}</dt>
                  <dd>
                    {p[k]}
                    {k === "beds" ? " BHK" : ""}
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
          {!Object.keys(p).length && (
            <p>As the buyer replies, their preferences will appear here.</p>
          )}
          {current.selected.length > 0 && (
            <p>Discussed · {current.selected.map((x) => x.name).join(" / ")}</p>
          )}
          {options.length > 0 && (
            <div className="ss-short">
              <small>LAYOUT MATCHES</small>
              {options.map((x) => (
                <div key={x.code}>
                  <b>{x.name}</b>
                  <p>
                    {x.area} ·{" "}
                    {[...new Set(x.plans.map((r) => r[0]))]
                      .filter((n) => !p.beds || p.beds === n)
                      .join(" / ")}{" "}
                    BHK
                  </p>
                </div>
              ))}
              <p>
                Based on area and BHK only. Price and availability need a
                current builder quote.
              </p>
            </div>
          )}
          <div className="ss-notes">
            <h4>Private rehearsal</h4>
            <p>
              Rule-based replies. No calls, messages, CRM updates or
              appointments. Only the latest 30 exchanges are shown. Reload to
              clear.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}
