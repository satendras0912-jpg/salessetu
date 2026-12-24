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

const { practiceProjects } = load("lib/voice/project-catalog.server.ts", {
  "server-only": {},
});
const catalog = practiceProjects("89bbcdc7-b930-41d4-b4e8-790f425f8e9c");
const kb = load("lib/voice/project-knowledge.ts");
const adaptive = load("lib/voice/adaptive.ts");
const engine = load("lib/voice/conversation.ts", {
  "./project-knowledge": kb,
  "./adaptive": adaptive,
});
const { start, converse, shortlist } = engine;
const next = (line, prev = start, speed) => converse(prev, line, "auto", catalog, speed);
function run(lines) {
  let state = start;
  return lines.map((line) => {
    const turn = next(line, state);
    assert.doesNotMatch(turn.reply, /अच्छा जी|undefined|NaN|[Aa]ch+h?a ji/);
    state = turn.state;
    return turn;
  });
}
const check = (name, fn) => test("Kavyarpit adaptive • " + name, fn);
const pairs = [
  ["हाँ, मैं घर देख रही हूँ", "हाँ, मैं घर देख रहा हूँ"],
  ["Haan main ghar dekh rahi hoon", "Haan main ghar dekh raha hoon"],
  ["जी, मैं खरीदना चाहती हूं", "जी, मैं खरीदना चाहता हूं"],
  ["Haan, main aa sakti hu", "Haan, main aa sakta hu"],
  ["हाँ, मैं बोल रही हूँ", "हाँ, मैं बोल रहा हूँ"],
  ["Yes, I am a woman", "Yes, I am a man"],
];
for (const [i, pair] of pairs.entries()) {
  for (const [n, line] of pair.entries()) {
    check("first person " + line, () => {
      const { state, reply } = next(line);
      assert.equal(state.style.form, n ? "masculine" : "feminine");
      assert.equal(state.profile.timeline, undefined);
      assert.doesNotMatch(reply, /मैम|सर,|Ma’am|Sir,/);
      if (i === 5) assert.match(reply, /your own use/);
      else if (i === 1 || i === 3) assert.match(reply, n ? /rahe hain/ : /rahi hain/);
      else assert.match(reply, n ? /रहे हैं/ : /रही हैं/);
    });
  }
}
for (const line of [
  "हाँ, मेरा नाम सीमा है", "हाँ, मैं राज हूँ", "जी, मेरी पत्नी देख रही हैं",
  "हाँ, मेरा भाई घर देख रहा है", "हाँ, उनकी बात थी “मैं देख रही हूँ”",
  "हाँ, मैं देख रही हूँ लेकिन मैं देख रहा हूँ", "Haan, hum ghar dekh rahe hain",
  "Yes, my wife is looking for a flat", "हाँ, मेरे पति ने कहा, मैं घर देख रहा हूँ",
  "हाँ, मैं घर देखना पसंद करूंगा और मेरी बहन भी", "हाँ, वेव सिटी में 3 BHK चाहिए",
]) {
  check("neutral " + line, () => {
    const { state, reply } = next(line);
    assert.equal(state.style.form, "neutral");
    assert.doesNotMatch(reply, /रह[ेी] हैं|रखना चाहें|मैम|सर,|Sir,|Ma’am|rahi hain|rahe hain/);
  });
}
for (const area of ["वेव सिटी", "सिद्धार्थ विहार"]) {
  for (const beds of [2, 3, 4]) {
    check(area + " " + beds + " BHK • same eligibility and visit handling", () => {
      const groups = pairs[0].map((line) => run([
        line, "अपने रहने के लिए", area + " में " + beds + " BHK चाहिए",
        "डेढ़ करोड़", "साइट विज़िट करनी है", "रविवार", "11 बजे",
      ]));
      groups.forEach((turns, n) => {
        assert.match(turns[1].reply, n ? /देख रहे हैं/ : /देख रही हैं/);
        assert.match(turns[2].reply, n ? /चाहेंगे/ : /चाहेंगी/);
        assert.match(turns[4].reply, n ? /आ सकते/ : /आ सकती/);
        assert.match(turns[5].reply, n ? /चाहेंगे/ : /चाहेंगी/);
        assert.match(turns[6].reply, /रविवार 11 बजे/);
        assert.doesNotMatch(turns[6].reply, /सुबह|शाम|बुकिंग|टीम/);
        assert.equal(turns[6].state.closed, "Visit interest only");
        assert.equal(turns[6].state.profile.budget, "₹1.5 Cr");
      });
      groups[0].forEach(({ state }, i) => {
        const other = groups[1][i].state;
        assert.deepEqual(state.profile, other.profile);
        assert.equal(state.next, other.next);
        assert.deepEqual(shortlist(state.profile, catalog), shortlist(other.profile, catalog));
      });
    });
  }
}
for (const [n,line] of pairs[0].entries()) {
  for (const [phrase, status] of [
    ["मैं अभी व्यस्त हूँ", "Busy"], ["अभी समय नहीं है", "Busy"],
    ["दोबारा फोन मत करना", "Do not contact"], ["No more messages", "Do not contact"],
    ["मुझे WhatsApp पर डिटेल भेजिए", "Details requested"],
    ["बाद में कॉल करना", "Callback requested"], ["wrong number", "Wrong number"],
    ["सलाहकार से बात करनी है", "Advisor requested"],
    ["मुझे नहीं चाहिए", "Declined"], ["अभी साइट विज़िट नहीं करनी", "Visit declined"],
  ]) {
    check(n + " • " + phrase, () => {
      const last = run([line,phrase]).at(-1);
      assert.equal(last.state.closed, status);
      assert.doesNotMatch(last.reply, /[?？]/);
      assert.throws(() => next("हाँ", last.state));
    });
  }
}
check("preference and correction", () => {
  const answers = run(["हाँ, मुझे मैम कहिए", "मुझे सर कहिए", "सिर्फ जी कहिए"]);
  assert.match(answers[0].reply, /^मैम,/);
  assert.match(answers[1].reply, /^सर,/);
  assert.match(answers[2].reply, /^जी,/);
  assert.equal(answers[2].state.style.form,"neutral");
});
check("correct agreement mid conversation", () => {
  const replies = run([pairs[0][1], "मैं घर देख रही हूँ", "अपने रहने के लिए", "तटस्थ भाषा में बोलिए"]);
  assert.match(replies[1].reply,/रही हैं/);
  assert.match(replies[2].reply,/रही हैं/);
  assert.equal(replies[3].state.style.form, "neutral");
});
check("do not use honorific vs actual opt out", () => {
  const turns = run(["Yes, call me sir", "Don't address me as sir", "Don't call me sir"]);
  assert.match(turns[0].reply, /^Sir,/);
  assert.doesNotMatch(turns[1].reply, /Sir,/);
  assert.equal(turns[2].state.closed,"Do not contact");
});
check("language switching keeps agreement and resets", () => {
  const turns = run([pairs[1][0],"Khud rehne ke liye","Please speak in English","3 BHK","हिंदी में बोलिए"]);
  assert.equal(turns[2].state.style.language, "en");
  assert.match(turns[3].reply, /location/);
  assert.match(turns[4].reply,/रही हैं/);
  assert.equal(next("हाँ").state.style.form, "neutral");
  assert.equal(start.style, undefined);
});
check("buyer pace and a direct request",()=>{
  for (const [wpm,pace] of [[95,"slow"],[145,"normal"],[195,"quick"]])
    assert.equal(next("जी", start, wpm).state.style.pace,pace);
  assert.equal(next("जी, धीरे बोलिए",start,195).state.style.pace,"slow");
});
check("calm price answer, no commitment",()=>{
  const answer=run(["हाँ","मैं नाराज़ हूँ, कीमत बताइए"]).at(-1);
  assert.match(answer.reply,/माफ़.*पुष्टि/);
  assert.equal(answer.state.style.calm,true);
});
check("shortened price answer",()=>{
  const short=run(["हाँ","संक्षेप में कीमत बताइए"]).at(-1);
  assert.ok(short.reply.length < 35);
  assert.doesNotMatch(short.reply,/स्टॉक|उपलब्धता/);
  assert.match(short.reply,/पुष्टि/);
});
check("detailed English facts",()=>{
  const turns=run(["Yes, I need a 3 BHK in Wave City","Please show options in detail","Calisto price","site visit","Sunday","11 am"]);
  assert.match(turns[1].reply,/864 sq ft carpet/);
  assert.match(turns[2].reply,/unconfirmed/);
  assert.match(turns[5].reply,/sunday 11 am/i);
  assert.doesNotMatch(turns[5].reply,/booked|confirmed/i);
  for(const t of turns) assert.doesNotMatch(t.reply,/[अ-ह]|nahi|kaunsa|hai\b/);
});
check("sensitive turn cannot set preferences",()=>{
  const answer=next("हाँ मैं घर देख रही हूँ, OTP 123456");
  assert.equal(answer.state.style.form,"neutral");
  assert.equal(answer.buyer,"[Private details omitted]");
  assert.equal(answer.state.confirmed,false);
});
check("no I/O or saved customer state",()=>{
  for(const path of ["lib/voice/adaptive.ts","lib/voice/conversation.ts","app/dashboard/channels/simulator/Conversation.tsx"])
    assert.doesNotMatch(read(path),/\b(fetch|postMessage|localStorage|sessionStorage|sendBeacon|XMLHttpRequest|WebSocket|getUserMedia|supabase|dangerouslySetInnerHTML|speechSynthesis)\b/);
  assert.throws(()=>converse(start,"हाँ","auto",[]));
});

const noExtras = /स्टॉक|कीमत|उपलब्धता|पुष्टि|बुकिंग|टीम|price|stock|availability|booking|unconfirmed|team|SKA|Nakshatra|लोन|loan/i;
for (const [name, script, expected] of [
  ["Hindi combined facts", ["हाँ, अपने रहने के लिए वेव सिटी में 3 BHK चाहिए"], "budget"],
  ["Hinglish combined facts", ["Haan self use Wave City 3 BHK 1.5 cr"], "timeline"],
  ["English combined facts", ["Yes, I need a 3 BHK in Wave City for myself"], "budget"],
  ["No verified floor plan volunteered", ["हाँ, अपने रहने के लिए वेव सिटी में 2 BHK चाहिए"], "budget"],
  ["No financing detour", ["हाँ, वेव सिटी में अपने रहने के लिए 3 BHK, दो करोड़, छह महीने में"], "next"],
  ["Area unknown", ["हाँ, अपने रहने के लिए", "अभी पता नहीं"], "beds"],
  ["Bedrooms unknown", ["हाँ, अपने रहने के लिए वेव सिटी", "अभी तय नहीं है"], "budget"],
  ["Budget unknown", ["हाँ, अपने रहने के लिए वेव सिटी में 3 BHK", "बजट अभी तय नहीं है"], "timeline"],
  ["Budget private", ["Yes self use Wave City 3 BHK", "I prefer not to share"], "timeline"],
  ["No false budget", ["हाँ, बजट पता नहीं है", "अपने रहने के लिए", "वेव सिटी में 3 BHK"], "timeline"],
  ["Budget and visit", ["हाँ, मैं घर देख रही हूँ", "अपने रहने के लिए", "वेव सिटी में 3 BHK", "डेढ़ करोड़। साइट विज़िट करनी है।"], "visit"],
  ["Time first", ["हाँ, 11 बजे साइट विज़िट करनी है"], "visit"],
]) {
  check("flow • " + name, () => {
    const turns = run(script);
    for (const {reply} of turns) {
      assert.doesNotMatch(reply, noExtras);
      assert.ok((reply.match(/[?？]/g) || []).length <= 1);
    }
    assert.equal(turns.at(-1).state.prompt, expected);
  });
}
check("flow • an explicitly requested list contains only layout matches", () => {
  const t = run(["हाँ, अपने रहने के लिए वेव सिटी में 4 BHK चाहिए", "विकल्प बताइए"]).at(-1);
  assert.match(t.reply,/Calisto.*Divine/);
  assert.doesNotMatch(t.reply,/Imperia|पुष्टि|कीमत|स्टॉक/);
});
check("flow • explicit stock question stays on topic",()=>{
  const t=run(["हाँ","Calisto का स्टॉक है?"]).at(-1);
  assert.match(t.reply,/उपलब्धता/);
  assert.doesNotMatch(t.reply,/कीमत|रेट|₹/);
});
check("flow • customer can supply previously skipped facts",()=>{
  const t=run(["हाँ, अपने रहने के लिए", "तय नहीं", "3 BHK", "वेव सिटी, डेढ़ करोड़"]).at(-1);
  assert.equal(t.state.profile.area,"Wave City");
  assert.equal(t.state.profile.budget,"₹1.5 Cr");
  assert.equal(t.state.prompt,"timeline");
});
check("flow • do not invent morning or evening",()=>{
  const t=run(["हाँ साइट विज़िट", "रविवार", "ग्यारह बजे"]).at(-1);
  assert.equal(t.state.profile.when,"रविवार 11 बजे");
  assert.doesNotMatch(t.reply,/सुबह|शाम|कन्फर्म|बुकिंग/);
});
check("flow • keep stated time of day",()=>{
  const t=run(["हाँ साइट विज़िट", "रविवार शाम 5 बजे"]).at(-1);
  assert.match(t.reply,/रविवार शाम 5 बजे/);
});
check("flow • visit left open without pushing for time",()=>{
  const t=run(["हाँ साइट विज़िट","अभी तय नहीं है"]).at(-1);
  assert.equal(t.state.closed,"Visit deferred");
  assert.doesNotMatch(t.reply,/[?]|बुकिंग/);
});
check("flow • separate nonbooking notice",()=>{
  assert.match(read("app/dashboard/channels/simulator/Conversation.tsx"),/कोई बुकिंग नहीं हुई है/);
});
