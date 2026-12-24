import { useState } from "react";
import {
  layouts,
  resolve,
  respond,
  topics,
  type Project,
  type Topic,
  type Turn,
} from "@/lib/voice/project-knowledge";
import type { Language } from "@/lib/voice/simulation";

type Props = {
  catalog: Project[];
  selection: Project[];
  onSelection: (projects: Project[]) => void;
  lang: Language;
  preferred?: number;
  onExit: (key: string) => void;
  onTurn: (turn: Turn) => void;
  listen: (text: string) => void;
  silence: () => void;
  playing: boolean;
};

export default function ProjectDesk({
  catalog,
  selection,
  onSelection,
  lang,
  preferred,
  onExit,
  onTurn,
  listen,
  silence,
  playing,
}: Props) {
  const [first = catalog[0], second] = selection;
  const [query, setQuery] = useState("");
  const [turn, setTurn] = useState<Turn>();
  const [filter, setFilter] = useState("");
  const selected = second ? [first, second] : [first];
  const beds = filter === "all" ? undefined : Number(filter) || preferred;
  const hi = lang === "hi";

  function clear() {
    silence();
    setTurn(undefined);
    setQuery("");
  }
  function ask(topic?: Topic) {
    const answer = topic
      ? { projects: selected, topic, beds }
      : resolve(catalog, selected, query, beds);
    clear();
    if ("exit" in answer) return onExit(answer.exit);
    if (answer.projects.length) {
      onSelection(answer.projects);
    }
    if (
      answer.beds !== beds &&
      answer.beds &&
      [2, 3, 4].includes(answer.beds)
    ) {
      setFilter(String(answer.beds));
    }
    setTurn(answer);
    onTurn(answer);
  }
  return (
    <details
      className="ss-kb"
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>
        {hi ? "सिया से प्रोजेक्ट का सवाल पूछें" : "Ask Siya about a project"} ·{" "}
        {catalog.length}
      </summary>
      <p>
        {hi
          ? "अभ्यास के लिए काल्पनिक सवाल पूछें। फोन या ईमेल न लिखें। स्कोर वही रहेगा।"
          : "Practice only · No change to your score. Use fictional questions without contact details."}
      </p>
      <div className="kb-select">
        <label>
          Project
          <select
            value={first.code}
            onChange={(e) => {
              const p = catalog.find((x) => x.code === e.target.value);
              if (!p) return;
              clear();
              onSelection(second && p !== second ? [p, second] : [p]);
            }}
          >
            {catalog.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compare with
          <select
            value={second?.code ?? ""}
            onChange={(e) => {
              clear();
              const p = catalog.find((x) => x.code === e.target.value);
              onSelection(p ? [first, p] : [first]);
            }}
          >
            <option value="">One project</option>
            {catalog
              .filter((p) => p !== first)
              .map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Layout
          <select
            value={filter}
            onChange={(e) => {
              clear();
              setFilter(e.target.value);
            }}
          >
            <option value="">
              {preferred ? preferred + " BHK · buyer" : "All BHK"}
            </option>
            {preferred && <option value="all">All BHK</option>}
            {[2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n} BHK
              </option>
            ))}
          </select>
        </label>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) ask();
        }}
      >
        <input
          autoComplete="off"
          aria-label="Buyer project question"
          maxLength={160}
          placeholder={hi ? "जैसे, Divine का 3 BHK?" : "Calisto vs Divine?"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button disabled={!query.trim()}>{hi ? "पूछें" : "Ask"}</button>
      </form>
      <div className="kb-picks">
        {(Object.keys(topics) as Topic[])
          .filter((k) => k !== "unknown")
          .map((k) => (
            <button
              key={k}
              aria-pressed={turn?.topic === k}
              onClick={() => ask(k)}
            >
              {topics[k][hi ? 0 : 1]}
            </button>
          ))}
      </div>
      {turn && (
        <div className="kb-answer" role="status">
          <small>SIYA · {turn.projects.map((p) => p.name).join(" / ")}</small>
          <p lang={hi ? "hi" : "hi-Latn"}>{respond(turn, lang)}</p>
          <button onClick={() => listen(respond(turn, "hi"))}>
            {playing ? "■ Stop" : "▷ Listen in Hindi"}
          </button>
          <button
            onClick={(e) => {
              const box = e.currentTarget.closest("details");
              if (box) {
                box.open = false;
                box.querySelector("summary")?.focus();
              }
            }}
          >
            {hi ? "बात जारी रखें" : "Resume question"}
          </button>
        </div>
      )}
      <div className="kb-cards">
        {selected.map((p) => (
          <article key={p.code}>
            <small>{p.area} · Ghaziabad</small>
            <h4>{p.name}</h4>
            <p>{p.address}</p>
            <table>
              <caption>Layout areas in sq ft</caption>
              <thead>
                <tr>
                  <th>BHK</th>
                  <th>Carpet</th>
                  <th>{p.areaType === "total" ? "Total" : "Saleable"}</th>
                </tr>
              </thead>
              <tbody>
                {layouts(p, turn?.beds ?? beds).map(([b, c, a]) => (
                  <tr key={c}>
                    <td>{b}</td>
                    <td>{c}</td>
                    <td>{a ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!layouts(p, turn?.beds ?? beds).length && (
              <p>No verified layout for this selection.</p>
            )}
            <p>{p.features}</p>
            <p>Declared completion · {p.completion}</p>
            <details>
              <summary>Sources · {p.checked}</summary>
              <p>{p.promoter}</p>
              <a href={p.url} target="_blank" rel="noreferrer">
                UP RERA · {p.rera}
              </a>
              <p>{p.source}</p>
              <a href={p.developer} target="_blank" rel="noreferrer">
                Developer overview ↗
              </a>
            </details>
          </article>
        ))}
      </div>
      <p>
        Compare carpet areas. Total and saleable are separate measures. A dash
        means unverified. Layouts do not establish stock or possession.
      </p>
    </details>
  );
}
