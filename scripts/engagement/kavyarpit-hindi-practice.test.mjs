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

const { checkHindi, HindiPractice, hindiPlayback, spokenUnits } = load(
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
const prefix = "Kavyarpit • Hindi audio • ";
function fixture() {
  const states = [],
    lines = [],
    mics = [],
    accepted = [];
  const local = { lang: "hi-IN", localService: true };
  let cancels = 0;
  class Engine {
    static async available(opts) {
      assert.deepEqual(opts, { langs: ["hi-IN"], processLocally: true });
      return "available";
    }
    processLocally = false;
    start() {
      assert.equal(this.lang, "hi-IN");
      assert.equal(this.processLocally, true);
      assert.equal(this.continuous, false);
      assert.equal(this.interimResults, false);
      mics.push(this);
    }
    abort() {
      this.aborted = true;
      this.onend();
    }
    result(transcript, isFinal = true) {
      this.onresult({ results: [{ isFinal, 0: { transcript } }] });
    }
  }
  const device = {
    isSecureContext: true,
    SpeechRecognition: Engine,
    speechSynthesis: {
      getVoices: () => [{ lang: "hi-IN", localService: false }, local],
      speak: (line) => lines.push(line),
      cancel() {
        cancels++;
        lines.at(-1)?.onend();
      },
    },
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
  };
  const player = new HindiPractice(device, (s) => states.push(s));
  return {
    device,
    player,
    states,
    lines,
    local,
    mics,
    accepted,
    listen: () => player.listen((t) => accepted.push(t)),
    cancels: () => cancels,
  };
}
test(
  prefix + "one final response, buyer memory and private Hindi playback",
  async () => {
    const { player, lines, local, mics, states } = fixture();
    assert.equal(mics.length, 0);
    assert.equal(projects.length, 5);
    let session = start;
    const next = () =>
      player.listen((text) => {
        const { state, reply } = converse(
          session,
          spokenUnits(text),
          "hi",
          projects,
        );
        session = state;
        if (!session.closed) player.speak(reply);
      });
    await next();
    mics[0].result("हाँ", false);
    assert.equal(lines.length, 0);
    const opening =
      "हाँ, खुद रहने के लिए वेव सिटी में चार बी एच के चाहिए, बजट डेढ़ करोड़ है";
    mics[0].result(opening);
    mics[0].result(opening);
    assert.equal(mics[0].aborted, true);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].voice, local);
    assert.match(lines[0].text, /कब तक/);
    assert.equal(session.profile.beds, 4);
    assert.equal(session.profile.budget, "₹1.5 Cr");
    lines[0].onend();
    await next();
    mics[1].result("बहुत महंगा है");
    assert.match(lines[1].text, /1\.5 करोड़/);
    await next();
    mics[2].result("दोबारा फोन मत करना");
    assert.equal(session.closed, "Do not contact");
    assert.equal(lines.length, 2);
    assert.equal(states.at(-1), "idle");
  },
);
test(prefix + "tap to interrupt and ignore late playback events", async () => {
  const t = fixture();
  t.player.speak("नमस्ते");
  await t.listen();
  assert.equal(t.cancels(), 1);
  t.lines[0].onerror();
  assert.equal(t.states.at(-1), "listening");
  t.player.stop();
  t.mics[0].result("late");
  assert.deepEqual(t.accepted, []);
  assert.equal(t.states.at(-1), "idle");
});
test(
  prefix + "no cloud fallback when Hindi recognition is missing",
  async () => {
    for (const status of ["unavailable", "downloadable", "downloading", null]) {
      const t = fixture();
      t.device.SpeechRecognition.available = async () => status;
      await t.listen();
      assert.equal(t.mics.length, 0);
      assert.ok(["pack", "noMic"].includes(t.states.at(-1)));
    }
    const t = fixture();
    delete t.device.SpeechRecognition.available;
    await t.listen();
    assert.equal(t.mics.length, 0);
    t.device.speechSynthesis.getVoices = () => [
      { lang: "hi-IN", localService: false },
      { lang: "en-IN", localService: true },
    ];
    t.player.speak("जी");
    assert.equal(t.lines.length, 0);
    assert.equal(t.states.at(-1), "noVoice");
  },
);
test(prefix + "no start without local flag or secure context", async () => {
  const t = fixture();
  t.device.SpeechRecognition = class {
    static async available() {
      return "available";
    }
    start() {
      t.mics.push(this);
    }
  };
  await t.listen();
  assert.equal(t.mics.length, 0);
  assert.equal(t.states.at(-1), "noMic");
  const u = fixture();
  u.device.isSecureContext = false;
  await u.listen();
  assert.equal(u.mics.length, 0);
});
test(prefix + "reset or navigation during capability check", async () => {
  const t = fixture();
  let release;
  t.device.SpeechRecognition.available = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = t.listen();
  t.player.stop();
  release("available");
  await pending;
  assert.equal(t.mics.length, 0);
  assert.equal(t.states.at(-1), "idle");
});
test(prefix + "permission denial, silence, long text and retry", async () => {
  const t = fixture();
  await t.listen();
  t.mics[0].onerror({ error: "not-allowed" });
  assert.equal(t.states.at(-1), "blocked");
  await t.listen();
  t.mics[1].onend();
  assert.equal(t.states.at(-1), "retry");
  await t.listen();
  t.mics[2].result("क".repeat(361));
  assert.equal(t.states.at(-1), "tooLong");
  await t.listen();
  t.mics[3].result("जी");
  assert.deepEqual(t.accepted, ["जी"]);
});
test(prefix + "time limits stop recognition and stale speech", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const t = fixture();
  await t.listen();
  ctx.mock.timers.tick(20001);
  assert.ok(t.mics[0].aborted);
  t.mics[0].result("late");
  assert.equal(t.accepted.length, 0);
  t.player.speak("नमस्ते");
  ctx.mock.timers.tick(60001);
  assert.equal(t.cancels(), 1);
});
test(prefix + "Hindi units and isolated practice boundaries", () => {
  assert.equal(
    converse(start, spokenUnits("रुक जाइए।"), "hi", projects).state.closed,
    "Ended",
  );
  assert.equal(spokenUnits("रुक जाइए।"), "रुक जाइए।");
  assert.equal(
    converse(start, spokenUnits("दोबारा कॉल ना करें"), "hi", projects).state
      .closed,
    "Do not contact",
  );
  assert.equal(spokenUnits("तीन बीएचके"), "3 BHK");
  assert.equal(hindiPlayback("₹90 lakh 4 BHK"), "90 लाख 4 बी एच के");
  assert.doesNotMatch(
    read("lib/voice/hindi-practice.ts"),
    /\b(fetch|WebSocket|MediaRecorder|getUserMedia|localStorage|sessionStorage|sendBeacon|supabase|install)\b/,
  );
});

test(
  prefix + "check recognition and voice separately without starting either",
  async () => {
    const t = fixture();
    assert.equal(
      await checkHindi(t.device),
      "हिन्दी पहचान · उपलब्ध। हिन्दी आवाज़ · उपलब्ध।",
    );
    t.device.SpeechRecognition.available = async () => "downloadable";
    t.device.speechSynthesis.getVoices = () => [
      { lang: "hi-IN", localService: false },
    ];
    assert.match(
      await checkHindi(t.device),
      /भाषा पैक तैयार नहीं है। हिन्दी आवाज़ · उपलब्ध नहीं/,
    );
    t.device.isSecureContext = false;
    assert.match(await checkHindi(t.device), /पहचान · उपलब्ध नहीं/);
    assert.equal(t.mics.length + t.lines.length, 0);
  },
);

test(prefix + "short prompt ending during mic check preserves the listener", async () => {
  const t = fixture();
  let release;
  t.device.SpeechRecognition.available = () => new Promise(resolve => { release = resolve; });
  t.player.speak("जी");
  const listening = t.player.listen(text => t.accepted.push(text), true);
  t.lines[0].onend();
  release("available");
  await listening;
  assert.equal(t.mics.length, 1);
  t.mics[0].result("अपनी फैमिली के लिए");
  assert.deepEqual(t.accepted, ["अपनी फैमिली के लिए"]);
});

test(prefix + "a lost pinned voice or missing clip never selects another speaker", () => {
  const t = fixture();
  t.player.pin(t.local);
  t.device.speechSynthesis.getVoices = () => [{ lang: "hi-IN", localService: true }];
  t.player.speak("जी");
  assert.equal(t.states.at(-1), "noVoice");
  t.player.speak("जी", 1, null);
  assert.equal(t.states.at(-1), "clipMissing");
  assert.equal(t.lines.length, 0);
});
