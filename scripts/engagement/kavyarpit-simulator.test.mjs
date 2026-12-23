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
test(prefix + "adaptive prompts and private local practice", () => {
  for (const lang of ["hi", "mix"]) {
    assert.match(
      question(0, lang, "Kavyarpit Realty", []),
      /Kavyarpit Realty.*AI/,
    );
    assert.notEqual(
      question(2, lang, "Kavyarpit Realty", ready),
      question(2, lang, "Kavyarpit Realty", examples[3].answers),
    );
  }
  for (const file of [
    "app/dashboard/channels/simulator/Simulator.tsx",
    "lib/voice/simulation.ts",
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
  prefix + "owner and enrollment checked server-side, only display name passed",
  async () => {
    const org = "kavyarpit-realty";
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
    });
  },
);
