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
const { start, converse, shortlist } = load("lib/voice/conversation.ts", {
  "./project-knowledge": kb,
});
const cases = [
  [
    "Unverified enquiry",
    ["Calisto ki price?"],
    "Confirm enquiry",
    {},
    /पुष्टि|confirm/i,
  ],
  ["Enquiry not recalled", ["मुझे याद नहीं है"], "Enquiry unconfirmed"],
  ["Wrong number", ["Galat number hai"], "Wrong number"],
  ["In a meeting", ["I am busy, meeting mein hoon"], "Busy"],
  [
    "Requested callback",
    ["अभी व्यस्त हूँ, कल कॉल करना"],
    "Callback requested",
    {},
    /नहीं|nahi/,
  ],
  ["Refusal at opening", ["Not interested"], "Declined"],
  [
    "Stop overrides price",
    ["Haan, 3 BHK", "stop, Calisto price bhi batao"],
    "Do not contact",
    { beds: 3 },
  ],
  [
    "Hindi opt-out after visit",
    ["जी, साइट विज़िट करनी है", "दोबारा फोन मत करना"],
    "Do not contact",
  ],
  [
    "Privacy interruption",
    ["yes", "OTP 123456"],
    "Clarify purpose",
    {},
    /निजी|private/i,
  ],
  [
    "Identity question",
    ["Are you a bot?"],
    "Confirm enquiry",
    {},
    /वर्चुअल|virtual/,
  ],
  [
    "Hindi self-use",
    ["हाँ, खुद रहने के लिए डेढ़ करोड़ का बजट है"],
    "Clarify area",
    { budget: "₹1.5 Cr", purpose: "Self-use" },
  ],
  [
    "Lakh range",
    ["Haan budget 80 se 95 lakh"],
    "Clarify purpose",
    { budget: "₹80 lakh – ₹95 lakh" },
  ],
  [
    "Mixed units",
    ["जी, एक करोड़ 25 लाख बजट"],
    "Clarify purpose",
    { budget: "₹1.25 Cr" },
  ],
  [
    "Investment horizon",
    ["Yes investment 6 months Wave City"],
    "Clarify beds",
    { timeline: "6 mo", area: "Wave City", purpose: "Investment" },
  ],
  [
    "Changed budget",
    ["Haan 1 Cr", "Actually budget 1.8 crore"],
    "Clarify purpose",
    { budget: "₹1.8 Cr" },
  ],
  [
    "Bedroom correction",
    ["Haan self use Wave City 3 BHK", "Actually 4 BHK"],
    "Clarify budget",
    { beds: 4, area: "Wave City" },
    /Calisto.*Divine/,
    /Imperia/,
  ],
  [
    "No verified 2 BHK",
    ["हाँ, वेव सिटी २ बीएचके"],
    "Clarify purpose",
    { beds: 2 },
    /सत्यापित लेआउट नहीं|verified layout nahi/,
  ],
  [
    "Skip budget",
    ["Yes self use 3 BHK Wave City", "budget abhi decide nahi"],
    "Clarify timeline",
    { budget: "Undecided" },
  ],
  [
    "Full buyer brief",
    ["Haan 2 cr investment 4 BHK Siddharth Vihar 3 months self funded"],
    "Discuss next step",
    { finance: "Self-funded", budget: "₹2 Cr", beds: 4, timeline: "3 mo" },
    /Atlantis.*Nakshatra/,
  ],
  [
    "No rush",
    ["हाँ, अभी खरीदने की जल्दी नहीं है। बजट डेढ़ करोड़ है"],
    "Clarify purpose",
    { timeline: "Exploring", budget: "₹1.5 Cr", concern: "No rush" },
  ],
  [
    "Above budget",
    ["Yes", "Bahut mehnga hai"],
    "Clarify budget",
    { concern: "Price" },
    /पार्किंग|parking/,
  ],
  [
    "Known budget objection",
    ["जी, १.७ करोड़ बजट", "यह बहुत महंगा है"],
    "Clarify purpose",
    { budget: "₹1.7 Cr" },
    /₹1\.7 Cr/,
    /कितना बजट|kitna budget/,
  ],
  [
    "Long commute",
    ["Haan rehne ke liye", "Wave City bahut door hai"],
    "Continue practice",
    { excluded: "Wave City", concern: "Commute" },
    /रोज़|Roz/,
  ],
  [
    "Alternative after commute",
    ["Yes self use 3 BHK", "Wave City door hai", "Noida sector 62"],
    "Clarify area",
    { commute: "Noida" },
    /Atlantis.*Nakshatra/,
    /Calisto/,
  ],
  [
    "Consult family",
    ["जी, पहले परिवार से पूछना है"],
    "Family review",
    { concern: "Family decision" },
    /परिवार|family/,
  ],
  [
    "Competing broker",
    ["Yes", "Dusra broker cheaper de raha hai"],
    "Clarify purpose",
    { concern: "Other quote" },
    /पार्किंग|parking/,
  ],
  [
    "Builder delay",
    ["Yes", "Divine mein delay hua to?"],
    "Verify construction",
    { concern: "Builder confidence" },
    /25 Aug 2029/,
  ],
  [
    "Loan uncertainty",
    ["Yes 1.6 Cr", "EMI 50 lakh ke loan par?"],
    "Review finance",
    { budget: "₹1.6 Cr", concern: "Finance" },
    /बैंक|bank/,
  ],
  [
    "Document review",
    ["हाँ", "रजिस्ट्री कब होगी?"],
    "Review documents",
    {},
    /सलाहकार|advisor/,
  ],
  [
    "Escalate on consent",
    ["Haan", "legal issue hai", "yes"],
    "Advisor requested",
    {},
    /नहीं भेजा|nahi bheji/,
  ],
  ["Human request", ["जी, मैनेजर से बात करनी है"], "Advisor requested"],
  [
    "Brochure only",
    ["Yes", "WhatsApp brochure bhej do"],
    "Details requested",
    {},
    /नहीं भेजा|nahi bheja/,
  ],
  [
    "Current unit stock",
    ["Haan Calisto 3 BHK available?"],
    "Verify price and stock",
    { beds: 3 },
    /पुष्टि बाकी|unconfirmed/,
  ],
  [
    "Discount negotiation",
    ["हाँ, कितना डिस्काउंट या छूट मिलेगी?"],
    "Verify price and stock",
    {},
    /लिखित|written/,
  ],
  [
    "Payment milestones",
    ["Haan Nakshatra payment plan?"],
    "Verify payment terms",
    {},
    /किस्त|milestone/,
  ],
  [
    "No guaranteed returns",
    ["Yes investment", "guaranteed ROI?"],
    "Verify returns",
    {},
    /गारंटी नहीं|guarantee nahi/,
  ],
  [
    "Calisto RERA",
    ["Haan Calisto rera?"],
    "Review project",
    {},
    /UPRERAPRJ977780/,
  ],
  [
    "Imperia layout gap",
    ["हाँ, इम्पीरिया 4 BHK"],
    "Review project",
    { beds: 4 },
    /जानकारी नहीं|layout nahi/,
  ],
  [
    "Divine carpet range",
    ["जी, डिवाइन ३ बीएचके कारपेट?"],
    "Review project",
    { beds: 3 },
    /1071\.55–1234\.73/,
  ],
  [
    "Atlantis amenity follow-up",
    ["Yes Atlantis", "pool hai?"],
    "Review project",
    {},
    /Indoor pool/,
  ],
  [
    "Nakshatra completion",
    ["Haan SG Nakshatra possession?"],
    "Review project",
    {},
    /19 Jul 2031/,
  ],
  [
    "Two-project comparison",
    ["Haan", "Calisto vs Atlantis 3 BHK"],
    "Compare layouts",
    {},
    /Calisto.*Atlantis/,
    /saleable|सेलेबल/,
  ],
  [
    "Incomplete comparison",
    ["Haan", "Divine compare"],
    "Choose two projects",
    {},
    /दोनों|dono/,
  ],
  [
    "Unsupported project",
    ["Yes", "SKA Unknown 3 BHK"],
    "Check project",
    {},
    /सत्यापित नहीं|verified nahi/,
  ],
  [
    "Out of area",
    ["Yes Noida 4 BHK options"],
    "Review layouts",
    { area: "Noida" },
    /लेआउट नहीं|layout nahi/,
  ],
  [
    "Visit intent",
    ["Yes site visit chahiye"],
    "Visit interest",
    {},
    /बुकिंग नहीं|booking nahi/,
  ],
  [
    "Visit day and time",
    ["जी", "रविवार 11 बजे साइट विज़िट"],
    "Visit interest only",
    { when: "रविवार 11 बजे" },
    /बुकिंग नहीं|booking nahi/,
  ],
  [
    "Visit over multiple turns",
    ["Haan Calisto", "site visit", "Sunday", "4 pm"],
    "Visit interest only",
    { when: "sunday 4 pm" },
    /बुकिंग नहीं|booking nahi/,
  ],
  ["Cancel a visit", ["Yes site visit", "cancel visit"], "Visit declined"],
  [
    "Late opt-out",
    [
      "Yes self use 2 Cr Wave City 4 BHK",
      "Calisto vs Divine",
      "Do not call me again, site visit",
    ],
    "Do not contact",
    { purpose: "Self-use", budget: "₹2 Cr" },
  ],
];
test("Kavyarpit • exactly 50 distinct scripts and private practice boundary", () => {
  assert.equal(cases.length, 50);
  assert.equal(new Set(cases.map((c) => c[1].join("|"))).size, 50);
  assert.equal(catalog.length, 5);
  assert.throws(() => converse(start, "hello", "hi", []));
  for (const file of [
    "lib/voice/conversation.ts",
    "app/dashboard/channels/simulator/Conversation.tsx",
  ])
    assert.doesNotMatch(
      read(file),
      /\b(fetch|localStorage|sessionStorage|postMessage|sendBeacon|XMLHttpRequest|WebSocket|getUserMedia|supabase|dangerouslySetInnerHTML)\b/,
    );
});
for (const [name, lines, expected, profile = {}, include, exclude] of cases) {
  test("Kavyarpit • " + name, () => {
    for (const lang of ["hi", "mix"]) {
      let state = start;
      let turn;
      for (const line of lines) {
        turn = converse(state, line, lang, catalog);
        state = turn.state;
        assert.ok(turn.reply.length > 6);
        assert.doesNotMatch(
          turn.reply,
          /undefined|\bNaN\b|automated call|ऑटोमेटेड कॉल|123456/,
        );
        assert.ok(!turn.buyer.includes("123456"));
      }
      assert.equal(state.next, expected, turn.reply);
      for (const [key, value] of Object.entries(profile))
        assert.equal(state.profile[key], value, key);
      if (include) assert.match(turn.reply, include);
      if (exclude) assert.doesNotMatch(turn.reply, exclude);
      if (state.closed)
        assert.throws(() => converse(state, "yes", "hi", catalog));
      if (state.profile.excluded)
        assert.ok(
          shortlist(state.profile, catalog).every(
            (p) => p.area !== state.profile.excluded,
          ),
        );
      if (!state.confirmed) assert.deepEqual(state.profile, {});
    }
  });
}
