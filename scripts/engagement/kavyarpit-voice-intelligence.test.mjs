import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

function read(path) {
  return readFileSync(new URL("../../" + path, import.meta.url), "utf8");
}
function load(path, dependencies = {}) {
  const source = read(path);
  const js = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  Function(
    "exports",
    "require",
    js,
  )(exports, (key) => {
    assert.ok(Object.hasOwn(dependencies, key), "Unexpected dependency " + key);
    return dependencies[key];
  });
  return exports;
}

const { HindiPractice, spokenUnits } = load(
  "lib/voice/hindi-practice.ts",
);
const { practiceProjects } = load("lib/voice/project-catalog.server.ts", {
  "server-only": {},
});
const projects = practiceProjects("89bbcdc7-b930-41d4-b4e8-790f425f8e9c");
const { converse, start } = load("lib/voice/conversation.ts", {
  "./project-knowledge": load("lib/voice/project-knowledge.ts"),
  "./adaptive": load("lib/voice/adaptive.ts"),
});
const { spokenTurn, estimate, speechSeconds, readBank, paceOf } = load("lib/voice/voice-intelligence.ts");
const cases = JSON.parse(read("scripts/engagement/kavyarpit-voice-cases.json"));
assert.equal(cases.length, 100);
assert.equal(new Set(cases.map(c => c.lines.join("|"))).size, 100);
assert.equal(projects.length, 5);
for (const [index, c] of cases.entries()) {
  test("Kavyarpit 3.1 " + (index + 1) + " · " + c.name, async () => {
    let state = start, turn; const devices = [];
    const utterances = [];
    const local = { lang: "hi-IN", name: "Hindi Fixture", voiceURI: "local-hi", localService: true };
    const second = { ...local, name: "Different", voiceURI: "other" };
    const player = new HindiPractice({
      isSecureContext: true,
      SpeechRecognition: class {
        static async available(opts) {
          assert.equal(opts.processLocally, true);
          return "available";
        }
        processLocally = false;
        start() { devices.push(this); }
        abort() { this.onend(); }
      },
      speechSynthesis: {
        getVoices: () => utterances.length ? [second, local] : [local, second],
        speak: u => utterances.push(u), cancel() {},
      },
      SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    }, () => {});
    player.pin(local);
    player.speak("नमस्ते जी");
    for (const line of c.lines) {
      assert.ok(!state.closed, "Closed too early on " + line);
      let calls = 0;
      await player.listen(text => {
        calls++;
        turn = spokenTurn(converse(state, spokenUnits(text), "auto", projects));
        state = turn.state;
        assert.doesNotMatch(turn.reply, /अच्छा जी|undefined|NaN|123456|@example|Undecided|९०००/);
        if (state.closed) {
          assert.doesNotMatch(turn.reply, /[?？]|बुकिंग पक्की|booking confirmed/i);
          assert.throws(() => converse(state, "yes", "auto", projects));
        } else {
          player.speak(turn.reply, paceOf(state.style));
        }
        if (state.prompt && state.next.startsWith("Clarify ") && state.prompt !== "visit") {
          assert.ok(!state.skipped?.includes(state.prompt), "Deferred field repeated");
        }
      }, true);
      const mic = devices.at(-1);
      assert.ok(mic.processLocally);
      mic.onspeechstart();
      const event = isFinal => ({results:[{isFinal,0:{transcript:line}}]});
      mic.onresult(event(false));
      assert.equal(calls, 0);
      mic.onresult(event(true));
      mic.onresult(event(true));
      assert.equal(calls, 1);
    }
    player.stop();
    assert.ok(utterances.every(u => u.voice === local && u.pitch === 1));
    assert.equal(state.next, c.next, turn.reply);
    for (const [k, v] of Object.entries(c.expect)) {
      if (k === "skip") {
        for (const key of v.split("+")) assert.ok(state.skipped?.includes(key), key);
      } else if (k === "has") assert.ok(turn.reply.includes(v), turn.reply);
      else if (k === "absent") assert.ok(!turn.reply.includes(v), turn.reply);
      else if (k === "private") assert.equal(turn.buyer, "[Private details omitted]");
      else assert.equal(String(state.profile[k] ?? state.style[k] ?? state[k]), v, k);
    }
  });
}
test("Kavyarpit 3.1 · local pack and illustrative cost", () => {
  assert.equal(estimate(90, "5.25"), "7.88");
  for (const invalid of ["", "-2", "NaN", "Infinity", "1e8", "0"]) assert.equal(estimate(60, invalid), null);
  assert.equal(speechSeconds("जी, आप बताइए।", 60), 3);
  assert.throws(() => readBank('{"जी":"https://invalid.example/audio.mp3"}'));
  assert.throws(() => readBank('[]'));
  assert.throws(() => readBank('{"जी":"data:text/html;base64,AA=="}'));
});
