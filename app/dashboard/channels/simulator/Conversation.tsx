"use client";
import { useState, useRef, useEffect } from "react";
import {
  converse,
  buyerDisplay,
  start,
  shortlist,
  type Exchange,
  type Profile,
} from "@/lib/voice/conversation";
import type { Language } from "@/lib/voice/simulation";
import { defaults, opening, type Locale } from "@/lib/voice/adaptive";
import type { Project } from "@/lib/voice/project-knowledge";
import { HindiPractice, spokenUnits, type VoiceState } from "@/lib/voice/hindi-practice";
import { estimate, speechSeconds, readBank, paceOf, spokenTurn, type VoiceBank } from "@/lib/voice/voice-intelligence";
import "./conversation.css";

const statusText: Record<VoiceState, string> = {
  idle: "जवाब बोलें या लिखें। माइक एक बार में एक जवाब सुनेगा।",
  checking: "हिन्दी पहचान की जाँच हो रही है…",
  listening: "अब बोलिए। आपकी आवाज़ इसी डिवाइस पर पहचानी जाएगी।",
  speaking: "सिया बोल रही हैं। बीच में बोलने के लिए माइक दबाएँ।",
  noMic: "इस ब्राउज़र में ऑफ़लाइन हिन्दी पहचान उपलब्ध नहीं है। जवाब लिखें।",
  noVoice: "चुनी हुई आवाज़ उपलब्ध नहीं है। दोबारा चलाएँ या टेक्स्ट पढ़ें।",
  blocked: "माइक की अनुमति नहीं मिली। ब्राउज़र में अनुमति जाँचें या जवाब लिखें।",
  pack: "डिवाइस पर हिन्दी भाषा पैक तैयार नहीं है। अभी जवाब लिखें।",
  tooLong: "एक बार में छोटा जवाब दें।",
  retry: "आवाज़ साफ़ नहीं मिली। फिर बोलें या लिखें।",
  clipMissing: "यह जवाब केवल टेक्स्ट में है। सिया की आवाज़ नहीं बदली गई।",
};

const languages = { auto: "Auto", hi: "हिन्दी", mix: "Hinglish", en: "English" } as const;
export const practice = [
  { name: "महिला · घर की तलाश", lines: [
    "हाँ, मैं घर देख रही हूँ", "अपने रहने के लिए", "वेव सिटी में 3 BHK चाहिए",
    "डेढ़ करोड़। साइट विज़िट करनी है।", "रविवार", "सुबह 11 बजे",
  ] },
  { name: "पुरुष · घर की तलाश", lines: [
    "हाँ, मैं घर देख रहा हूँ", "अपने रहने के लिए", "वेव सिटी में 3 BHK चाहिए",
    "डेढ़ करोड़। साइट विज़िट करनी है।", "रविवार", "सुबह 11 बजे",
  ] },
  { name: "Hinglish · language switch", lines: [
    "Haan, main ghar dekh rahi hoon", "Khud rehne ke liye", "Please speak in English",
    "I want a 3 BHK in Wave City", "Please show options in detail", "Do not contact me",
  ] },
  { name: "संबोधन और गति", lines: [
    "हाँ, मुझे घर चाहिए", "मुझे मैम कहिए", "सिर्फ जी कहिए", "धीरे बोलिए", "मैं अभी व्यस्त हूँ",
  ] },
  { name: "बजट और नाराज़गी", lines: [
    "हाँ, मैं निवेश के लिए देख रहा हूँ", "वेव सिटी", "3 BHK",
    "मैं नाराज़ हूँ, कीमत साफ बताइए", "दोबारा कॉल मत करना",
  ] },
  { name: "बजट अभी तय नहीं", lines: [
    "हाँ, अपने रहने के लिए वेव सिटी में 3 BHK चाहिए", "अभी पता नहीं", "छह महीने में",
    "साइट विज़िट", "अभी तय नहीं है",
  ] },
];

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
  examples = practice,
  recordings,
}: {
  projects: Project[];
  orgName: string;
  initialLang: Language;
  onGuided?: () => void;
  recordings?: VoiceBank;
  examples?: { name: string; lines: string[] }[];
}) {
  const [mode, setMode] = useState<Locale | "auto">("auto");
  const [wpm, setWpm] = useState("");
  const [paced, setPaced] = useState(false);
  const [startedIn, setStartedIn] = useState<Locale>(initialLang);
  const [history, setHistory] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [caseId, setCase] = useState("");
  const chat = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const player = useRef<HindiPractice | null>(null);
  const [status, setStatus] = useState<VoiceState>("idle");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [bank, setBank] = useState(recordings);
  const [source, setSource] = useState(recordings ? "siya" : "text");
  const [packError, setPackError] = useState("");
  const [rate, setRate] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [overlap, setOverlap] = useState(false);
  const cost = estimate(seconds, rate);
  const reading = status === "speaking";
  const listening = status === "listening" || status === "checking";
  useEffect(() => {
    const session = new HindiPractice(window, setStatus);
    player.current = session;
    const unsubscribe = session.watchVoices(setVoices);
    const quiet = () => session.stop();
    const hide = () => { if (document.hidden) quiet(); };
    window.addEventListener("pagehide", quiet);
    document.addEventListener("visibilitychange", hide);
    return () => {
      session.stop("idle", true);
      player.current = null;
      unsubscribe();
      window.removeEventListener("pagehide", quiet);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  if (!projects.length) return null;
  const initial = mode === "auto" ? initialLang : mode;
  const current = history[history.length - 1]?.state ?? { ...start, style: defaults(initial) };
  const style = current.style ?? defaults(initial);
  const lang = mode === "auto" ? style.language : mode;
  const recent = history.at(-1)?.reply ?? opening(initial, orgName);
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
    player.current?.stop();
    setSeconds(0);
    setOverlap(false);
    setHistory([]);
    setMode("auto");
    setWpm("");
    setPaced(false);
    setCase(name);
    setDraft("");
    scroll(false);
  }
  function play(line: string, pace = paceOf(style)) {
    if (source === "text") return;
    const clip = source === "siya" ? (bank && Object.hasOwn(bank, line) ? bank[line] : null) : undefined;
    player.current?.speak(line, pace, clip);
  }
  function submit(value: string, spoken = false) {
    if (!value.trim() || current.closed || value.length > 360) return;
    player.current?.stop();
    const raw = spoken ? spokenUnits(value) : value;
    const exchange = converse(current, raw, mode, projects, Number(wpm) || undefined);
    const turn = spokenTurn(exchange);
    if (spoken && turn.buyer === raw.trim()) turn.buyer = value.trim();
    const speed = paceOf(turn.state.style ?? style);
    setSeconds((old) => old + (history.length ? 0 : speechSeconds(opening(initial, orgName))) +
      speechSeconds(turn.buyer, Number(wpm) || 145) + speechSeconds(turn.reply, 145 * speed));
    if (!history.length) setStartedIn(initial);
    setHistory([...history.slice(-29), turn]);
    setDraft("");
    scroll(!spoken && !caseId);
    if (!turn.state.closed || turn.state.closed === "Visit interest only")
      play(turn.reply, speed);
  }
  const hints = lang === "en"
    ? current.confirmed
      ? ["Please show options in detail", "Price seems high", "I am busy"]
      : ["Yes, I am looking for a home", "Yes, my budget is 1.5 Cr", "I’m busy"]
    : current.confirmed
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
          "हाँ, मैं घर देख रही हूँ",
          "हाँ, मैं घर देख रहा हूँ",
          "जी, अभी बात कर सकते हैं",
          "अभी व्यस्त हूँ",
        ]
      : [
          "Haan, main ghar dekh rahi hoon",
          "Haan, main ghar dekh raha hoon",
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
          <h1>Siya · Voice Intelligence <small>3.1</small></h1>
          <p>सिया को सुनें, फिर ग्राहक की तरह जवाब दें। केवल काल्पनिक जानकारी इस्तेमाल करें।</p>
        </div>
        <span className="ss-mode">●　Simulator only</span>
      </header>
      <div className="ss-toolbar">
        <div className="ss-toggle">
          {(["auto", "hi", "mix", "en"] as const).map((l) => (
            <button
              key={l}
              aria-pressed={mode === l}
              onClick={() => { player.current?.stop(); setMode(l); }}
            >
              {languages[l]}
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
            {history.length < 30 && <p>{opening(history.length ? startedIn : initial, orgName)}</p>}
            {history.map((t, i) => (
              <div key={i + ":" + t.buyer}>
                <p className="ss-buyer">
                  <small>BUYER</small>
                  {t.buyer}
                </p>
                <p>
                  <small>SIYA</small>
                  {paced && i === history.length - 1 && !current.closed
                    ? t.reply.split(" ").map((word, n) => (
                      <span key={n} className="ss-word" style={{
                        animationDelay: n * (style.pace === "slow" || style.calm ? 460 : style.pace === "quick" ? 235 : 335) + "ms",
                      }}>{word} </span>
                    ))
                    : t.reply}
                </p>
              </div>
            ))}
          </div>
          <div className="ss-audio" aria-label="Voice practice">
            <div className="ss-voice-buttons">
              <button disabled={source === "text" || listening} onClick={() => reading ? player.current?.stop() : play(recent)}>
                {reading ? "■ रोकें" : "▶ सिया को सुनें"}
              </button>
              {!current.closed && <button className="ss-talk" onClick={() => {
                if (listening) return player.current?.stop();
                if (overlap && !reading && source !== "text") play(recent);
                void player.current?.listen(text => submit(text, true), overlap && source !== "text");
              }}>
                {listening ? "■ माइक बंद करें" : reading ? "बीच में बोलें" : "● माइक से बोलें"}
              </button>}
            </div>
            <p role="status">{current.closed && status === "idle" ? "अभ्यास समाप्त। माइक बंद है।" : statusText[status]}</p>
            <details>
              <summary>{source === "siya" ? "सिया की रिकॉर्डिंग" : source === "text" ? "आवाज़ चुनें" : "डिवाइस की हिन्दी आवाज़"} · सेटिंग्स</summary>
              <select aria-label="Playback voice" value={source} onChange={e => {
                const id = e.target.value;
                player.current?.stop();
                const selected = voices.find(v => v.voiceURI === id);
                if (selected) player.current?.pin(selected);
                setSource(id);
                setOverlap(false);
              }}>
                {bank && <option value="siya">सिया · निजी रिकॉर्डिंग</option>}
                <option value="text">केवल टेक्स्ट</option>
                {voices.filter(v => v.voiceURI).map(v => <option key={v.voiceURI} value={v.voiceURI}>डिवाइस · {v.name}</option>)}
              </select>
              <label><input type="checkbox" disabled={source === "text" || listening} checked={overlap}
                onChange={e => setOverlap(e.target.checked)} /> माइक दबाने पर सिया का सवाल सुनते हुए बोलें। हेडफ़ोन लगाएँ।</label>
              <p>यहाँ सिर्फ़ ऑफ़लाइन हिन्दी पहचान चलती है। कोई ऑडियो सेव नहीं होता। निजी आवाज़ केवल मिलते हुए हिन्दी जवाबों पर चलेगी।</p>
              {!recordings && <label>निजी रिकॉर्डिंग लोड करें
                <input type="file" accept=".json" onChange={async e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    if (file.size > 6000000) throw Error();
                    const data = readBank(await file.text());
                    player.current?.stop();
                    setBank(data);
                    setSource("siya");
                    setPackError("");
                  } catch { setPackError("फ़ाइल जाँचें। आवाज़ नहीं बदली गई।"); }
                }} />
              </label>}
              {packError && <p role="alert">{packError}</p>}
            </details>
          </div>
          {current.closed ? (
            <div className="ss-report">
              <h3>{current.closed}</h3>
              {current.closed === "Visit interest only" && (
                <p>केवल समय की पसंद दर्ज हुई। कोई बुकिंग नहीं हुई है।</p>
              )}
              <p>No action taken outside practice.</p>
              <button onClick={() => reset(caseId)}>Practise again</button>
            </div>
          ) : (
            <>
              {active ? (
                <div className="ss-picks">
                  {next ? (
                    <button onClick={() => submit(next)}>
                      Next buyer reply　·　{buyerDisplay(next)}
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
                  onChange={(e) => { player.current?.stop(); setDraft(e.target.value); }}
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
          <small>SIYA · इस बातचीत में</small>
          <dl aria-label="Current speaking preferences">
            <div><dt>भाषा</dt><dd>{languages[lang]}</dd></div>
            <div><dt>शब्दों का रूप</dt><dd>{({ neutral: "तटस्थ", feminine: "देख रही हैं", masculine: "देख रहे हैं" })[style.form]}</dd></div>
            <div><dt>संबोधन</dt><dd>{style.title === "sir" ? "सर" : style.title === "maam" ? "मैम" : "जी"}</dd></div>
            <div><dt>अंदाज़</dt><dd>{style.calm ? "शांत" : style.detail === "brief" ? "संक्षिप्त" : style.detail === "detailed" ? "विस्तार से" : "सहज"}</dd></div>
            <div><dt>पढ़ने की गति</dt><dd>{style.calm || style.pace === "slow" ? "धीमी" : style.pace === "quick" ? "तेज़" : "सामान्य"}</dd></div>
          </dl>
          <label className="ss-pace">ग्राहक की गति
            <select value={wpm} onChange={(e) => {
              setWpm(e.target.value);
              setPaced(!!e.target.value);
            }}>
              <option value="">शब्दों से संकेत</option>
              <option value="95">धीमी · 95 शब्द/मिनट</option>
              <option value="145">सामान्य · 145 शब्द/मिनट</option>
              <option value="195">तेज़ · 195 शब्द/मिनट</option>
            </select>
          </label>
          <label className="ss-pace">
            <input type="checkbox" checked={paced} onChange={(e) => setPaced(e.target.checked)} />
            जवाब एक-एक शब्द करके दिखाएँ
          </label>
          <p>Auto में भाषा खुद बदलती है। चुनी गई गति अगले जवाब पर लागू होगी। “धीरे बोलिए” भी लिख सकते हैं।</p>
          <hr />
          <details className="ss-cost">
            <summary>अनुमानित समय · {Math.floor(seconds / 60)} मि {seconds % 60} से</summary>
            <label>कुल दर ₹ प्रति मिनट
              <input type="number" min="0.01" step="0.01" max="9999" value={rate} placeholder="दर भरें"
                onChange={e => setRate(e.target.value)} />
            </label>
            <output>{cost === null ? "दर दर्ज करने पर अनुमान दिखेगा।" : "अनुमान ₹" + cost}</output>
            <p>संवाद के शब्दों और गति पर आधारित। विराम, किराया और टैक्स अलग हैं। कोई वास्तविक खर्च नहीं।</p>
          </details>
          <hr />
          <small>BUYER SUMMARY</small>
          <h3 data-stage={current.next}>{current.next}</h3>
          <dl>
            {fields.map(([k, label]) =>
              p[k] !== undefined && p[k] !== "Undecided" ? (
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
                Layout matches by location and BHK only.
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
