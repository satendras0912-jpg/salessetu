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
const { steps, simulate, examples, exits, question } = load(
  "lib/voice/simulation.ts",
);
const { practiceProjects } = load("lib/voice/project-catalog.server.ts", {
  "server-only": {},
});
const orgId = "89bbcdc7-b930-41d4-b4e8-790f425f8e9c";
const catalog = practiceProjects(orgId);
const { resolve, respond, layouts, topics } = load(
  "lib/voice/project-knowledge.ts",
);
const prefix = "Kavyarpit Realty • ";
const ready = examples[0].answers;
test(prefix + "examples and buyer intent", () => {
  const expected = [
    [100, "Hot"],
    [87, "Hot"],
    [68, "Warm"],
    [31, "Cold"],
    [75, "Declined"],
    [10, "Review"],
    [0, "Stop"],
    [26, "Stop"],
    [3, "Review"],
  ];
  assert.equal(examples.length, expected.length);
  examples.forEach(({ answers }, i) => {
    const r = simulate(answers);
    assert.deepEqual([r.points, r.band], expected[i]);
    assert.equal(r.visit, i === 0);
    assert.ok(r.tips.length);
    assert.throws(() => simulate([...answers, "confirmed"]));
  });
  assert.match(simulate(examples[1].answers).outcome.next, /permission/);
  assert.match(simulate(examples[4].answers).outcome.next, /No follow-up/);
  assert.throws(() => simulate(["site_visit"]));
});
test(
  prefix + "all response paths, rubric boundaries and exit precedence",
  () => {
    const seen = new Set();
    let complete = 0;
    function walk(path) {
      const result = simulate(path);
      if (result.outcome) {
        if (result.answered === 7) {
          complete++;
          const p = result.points;
          assert.ok(p >= 0 && p <= 100);
          assert.equal(result.band, p < 45 ? "Cold" : p < 75 ? "Warm" : "Hot");
          seen.add(p);
        }
        return;
      }
      assert.equal(result.band, "In progress");
      for (const exit of exits) {
        const stop = simulate([...path, exit.key]);
        assert.ok(stop.outcome);
        assert.equal(stop.points, result.points);
        assert.equal(stop.visit, false);
        assert.equal(
          stop.band,
          exit.key === "busy"
            ? "Review"
            : exit.key === "not_interested"
              ? "Declined"
              : "Stop",
        );
      }
      for (const choice of steps[path.length].options)
        walk([...path, choice.key]);
    }
    walk([]);
    assert.equal(complete, 11200);
    for (const threshold of [44, 45, 74, 75]) assert.ok(seen.has(threshold));
  },
);
test(prefix + "consistent sales role in the simulator and script preview", () => {
  const ui = read("app/dashboard/channels/simulator/Simulator.tsx");
  const preview = read("app/dashboard/channels/voice-controls.tsx");
  assert.match(ui, /Siya <small>Sales Assistant<\/small>/);
  assert.match(preview, /सेल्स असिस्टेंट सिया हूँ। यह एक ऑटोमेटेड कॉल है।/);
  assert.match(preview, /Sales Assistant Siya hoon\. Yeh ek automated call hai\./);
});

test(prefix + "same opening for a new practice session and its transcript", () => {
  const org = "Kavyarpit Realty Pvt Ltd";
  const openings = {
    hi: "नमस्ते, मैं Kavyarpit Realty Pvt Ltd की सेल्स असिस्टेंट सिया हूँ। क्या आपने प्रॉपर्टी के लिए पूछा था और अभी दो मिनट बात कर सकते हैं?",
    mix: "Namaste, main Kavyarpit Realty Pvt Ltd ki Sales Assistant Siya hoon. Kya aapne property ki enquiry ki thi aur abhi do minute baat kar sakte hain?",
  };
  for (const [lang, expected] of Object.entries(openings)) {
    assert.equal(question(0, lang, org, []), expected);
    for (const { answers } of examples)
      assert.equal(question(0, lang, org, answers), expected);
  }
});

test(prefix + "adaptive prompts and private local practice", () => {
  for (const lang of ["hi", "mix"]) {
    assert.notEqual(
      question(2, lang, "Kavyarpit Realty", ready),
      question(2, lang, "Kavyarpit Realty", examples[3].answers),
    );
  }
  for (const file of [
    "app/dashboard/channels/simulator/Simulator.tsx",
    "lib/voice/simulation.ts",
    "lib/voice/project-knowledge.ts",
    "app/dashboard/channels/simulator/ProjectDesk.tsx",
  ]) {
    assert.doesNotMatch(
      read(file),
      /\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|sendBeacon|getUserMedia|SpeechRecognition|supabase)\b/,
    );
  }
  assert.match(
    read("app/dashboard/channels/simulator/Simulator.tsx"),
    /v\.localService/,
  );
});
test(
  prefix + "owner and enrollment checked before scoped project data",
  async () => {
    const org = orgId;
    let context = {
      organization: { id: org },
      membership: { isOwner: false, organizationId: org },
    };
    let enrolled = false;
    let reads = 0;
    const jsx = (type, props) => ({ type, props });
    const { default: Page } = load(
      "app/dashboard/channels/simulator/page.tsx",
      {
        "react/jsx-runtime": { jsx, jsxs: jsx },
        "next/link": {},
        "next/navigation": {
          redirect: () => {
            throw Error("denied");
          },
        },
        "@/lib/auth/access-control": {
          requirePermissionAccess: async ({ allOf }) => {
            assert.deepEqual(allOf, ["dashboard.view", "leads.view"]);
            return { context };
          },
        },
        "@/lib/voice/tenant": {
          setupFor: async (id) => {
            assert.equal(id, org);
            reads++;
            return enrolled
              ? {
                  organization_id: org,
                  legal_name: "Kavyarpit Realty",
                  agent_ref: "hidden",
                }
              : null;
          },
        },
        "@/lib/voice/project-catalog.server": { practiceProjects },
        "./Simulator": { default: "Simulator" },
      },
    );
    await assert.rejects(Page(), /denied/);
    context.membership = { isOwner: true, organizationId: null };
    await assert.rejects(Page(), /denied/);
    assert.equal(reads, 0);
    context.membership.organizationId = org;
    await assert.rejects(Page(), /denied/);
    enrolled = true;
    const view = await Page();
    assert.deepEqual(view.props.children[1].props, {
      orgName: "Kavyarpit Realty",
      projects: catalog,
    });
  },
);

test(prefix + "project snapshot and scope", () => {
  assert.deepEqual(practiceProjects(""), []);
  assert.deepEqual(practiceProjects("Kavyarpit Realty"), []);
  assert.equal(catalog.length, 5);
  assert.equal(new Set(catalog.map((p) => p.rera)).size, 5);
  assert.equal(catalog.flatMap((p) => p.plans).length, 17);
  for (const p of catalog) {
    assert.match(p.rera, /^UPRERAPRJ\d{6}\/\d{2}\/20\d{2}$/);
    assert.equal(new URL(p.url).hostname, "www.up-rera.in");
    assert.ok(!p.code.includes("DEMO"));
    for (const [b, c, other] of p.plans) {
      assert.ok([3, 4].includes(b));
      if (other) assert.ok(other > c);
    }
    for (const alias of p.aliases) {
      const reply = resolve(catalog, [catalog[0]], alias + " रेरा");
      assert.equal(reply.projects[0].code, p.code);
      assert.match(respond(reply, "hi"), new RegExp(p.rera));
    }
    for (const lang of ["hi", "mix"]) {
      for (const topic of Object.keys(topics)) {
        const result = respond({ topic, projects: [p] }, lang);
        assert.ok(result.length > 10);
        assert.doesNotMatch(result, /₹|undefined|null|\bNaN\b/);
      }
    }
  }
});

test(prefix + "all pairs, area types and BHK constraints", () => {
  for (const a of catalog)
    for (const b of catalog) {
      if (a === b) continue;
      for (const lang of ["hi", "mix"]) {
        const q = resolve(catalog, [a], a.name + " vs " + b.name + " 3 BHK", 4);
        const reply = respond(q, lang);
        assert.equal(q.topic, "compare");
        assert.ok(reply.includes(a.name) && reply.includes(b.name));
        assert.match(reply, /3 BHK/);
        assert.doesNotMatch(reply, /4 BHK|saleable|total|2225|1630/);
      }
    }
  assert.equal(
    layouts(catalog[4], 3).filter((row) => row[2] === 2225).length,
    2,
  );
  assert.equal(catalog[4].areaType, "total");
  assert.equal(layouts(catalog[1], 4).length, 0);
  assert.match(
    respond(resolve(catalog, [catalog[1]], "४ बीएचके"), "mix"),
    /nahi hai/,
  );
});

test(prefix + "opt-outs, sensitive enquiries and missing facts", () => {
  const ask = (query) => resolve(catalog, [catalog[0]], query);
  for (const q of [
    "STOP price",
    "don't call",
    "do not contact",
    "कॉल मत करना",
    "call mat kro",
  ]) {
    assert.deepEqual(ask(q), { exit: "do_not_call" });
    assert.equal(simulate(["confirmed", ask(q).exit]).band, "Stop");
  }
  for (const [q, topic] of [
    ["३ BHK उपलब्ध है?", "price"],
    ["Calisto price", "price"],
    ["कब मिलेगा possession", "completion"],
    ["EMI kitni hogi", "payment"],
    ["किस्त", "payment"],
    ["site visit", "visit"],
    ["bahut mehnga hai", "objection"],
    ["guaranteed ROI", "returns"],
    ["SKA Unknown size", "unknown"],
    ["SKA Divine vs SG Unknown size", "unknown"],
    ["<script>foo</script>", "unknown"],
  ]) {
    assert.equal(ask(q).topic, topic, q);
    assert.doesNotMatch(respond(ask(q), "mix"), /<script>|₹|confirmed booking/);
  }
  assert.match(respond(ask("possession"), "mix"), /declared completion.*alag/);
  assert.match(respond(ask("price"), "mix"), /unconfirmed/);
  assert.match(respond(ask("payment plan"), "mix"), /verify hona baaki/);
});
