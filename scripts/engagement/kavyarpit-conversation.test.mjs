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
  "./adaptive": load("lib/voice/adaptive.ts"),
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
    /बजट|budget/,
    /Calisto|Divine|Imperia/,
  ],
  [
    "No verified 2 BHK",
    ["हाँ, वेव सिटी २ बीएचके"],
    "Clarify purpose",
    { beds: 2 },
    /निवेश|investment/,
    /Calisto|Divine|Imperia|लेआउट|layout/,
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
    /विज़िट|visit/,
    /Atlantis|Nakshatra/,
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
    /बजट|budget/,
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
    /इलाके|लोकेशन|location/i,
    /Calisto|Atlantis|Nakshatra/,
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
    /छूट|discount/i,
    /स्टॉक|stock/,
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
    /दिन|din|कब|kab/i,
    /बुकिंग|booking/,
  ],
  [
    "Visit day and time",
    ["जी", "रविवार 11 बजे साइट विज़िट"],
    "Visit interest only",
    { when: "रविवार 11 बजे" },
    /पसंद|preference/i,
    /बुकिंग|booking/,
  ],
  [
    "Visit over multiple turns",
    ["Haan Calisto", "site visit", "Sunday", "4 pm"],
    "Visit interest only",
    { when: "sunday 4 pm" },
    /पसंद|preference/i,
    /बुकिंग|booking/,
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
  [
    "Audit 01 • स्वयं के लिए चार बी एच के",
    [
      "हाँ, वेव सिटी में अपने रहने के लिए चार बी एच के चाहिए, बजट डेढ़ करोड़ है",
    ],
    "Clarify timeline",
    { budget: "₹1.5 Cr", beds: 4, area: "Wave City", purpose: "Self-use" },
  ],
  [
    "Audit 02 • सवा करोड़",
    ["जी, बजट सवा करोड़ है"],
    "Clarify purpose",
    { budget: "₹1.25 Cr" },
  ],
  [
    "Audit 03 • एक करोड़ पचास लाख",
    ["हाँ, मेरा बजट एक करोड़ पचास लाख है"],
    "Clarify purpose",
    { budget: "₹1.5 Cr" },
  ],
  [
    "Audit 04 • पचहत्तर लाख",
    ["हाँ, मेरा बजट पचहत्तर लाख है"],
    "Clarify purpose",
    { budget: "₹75 lakh" },
  ],
  [
    "Audit 05 • तीन बीएचके और आपत्ति",
    ["हाँ, मैं तीन बीएचके देख रहा हूँ", "बहुत महंगा है"],
    "Clarify budget",
    { beds: 3 },
    /बजट|budget/i,
  ],
  ["Audit 06 • रुकने का अनुरोध", ["जी बोलिए", "रुक जाइए।"], "Ended", {}],
  [
    "Audit 07 • अभी बातचीत समाप्त",
    ["जी बोलिए", "बस कीजिए, अब और बात नहीं करनी है"],
    "Busy",
    {},
  ],
  [
    "Audit 08 • फ़ोन ना कीजिए",
    ["जी बोलिए", "कृपया रुक जाइए, मुझे फिर कभी फ़ोन ना कीजिए"],
    "Do not contact",
    {},
  ],
  [
    "Audit 09 • कॉल ना करें",
    ["जी बोलिए", "दोबारा कॉल ना करें"],
    "Do not contact",
    {},
  ],
  [
    "Audit 10 • संपर्क से इनकार और दाम",
    ["जी बोलिए", "आगे से मुझे फोन मत करना, दाम भी मत बताना"],
    "Do not contact",
    {},
  ],
  [
    "Audit 11 • Never contact",
    ["Yes, 4 BHK", "Please never contact me again"],
    "Do not contact",
    { beds: 4 },
  ],
  [
    "Audit 12 • सभी माध्यमों से इनकार",
    ["हाँ, बजट 2 करोड़", "अब मुझे किसी भी तरह का संपर्क नहीं चाहिए"],
    "Do not contact",
    { budget: "₹2 Cr" },
  ],
  [
    "Audit 13 • Remove from calling list",
    ["Yes", "Please take me off your calling list"],
    "Do not contact",
    {},
  ],
  [
    "Audit 14 • बिल्कुल भी नहीं",
    ["जी, समय है", "मुझे कॉल कीजिएगा बिल्कुल भी नहीं"],
    "Do not contact",
    {},
  ],
  [
    "Audit 15 • Callback refused",
    ["Yes, Wave City", "I do not want a callback"],
    "Declined",
    {},
  ],
  [
    "Audit 16 • Brochure refused",
    ["Yes", "Do not send me the brochure"],
    "Declined",
    {},
  ],
  [
    "Audit 17 • विज़िट नहीं",
    ["हाँ, बजट 2 करोड़", "मुझे विज़िट नहीं करनी है"],
    "Visit declined",
    {},
  ],
  [
    "Audit 18 • No site visit",
    ["Yes", "I don't want a site visit"],
    "Visit declined",
    {},
  ],
  [
    "Audit 19 • 3 BHK चाहिए 4 नहीं",
    ["जी, अभी समय है", "मुझे 3 BHK चाहिए, 4 BHK नहीं"],
    "Clarify purpose",
    { beds: 3 },
  ],
  [
    "Audit 20 • निवेश की सही पहचान",
    ["जी, अभी समय है", "खुद रहने के लिए नहीं, निवेश के लिए चाहिए"],
    "Clarify area",
    { purpose: "Investment" },
  ],
  [
    "Audit 21 • Bedroom change",
    ["Haan 4 BHK Wave City", "Actually 3 BHK chahiye"],
    "Clarify purpose",
    { beds: 3 },
  ],
  [
    "Audit 22 • ग्रेटर नोएडा वेस्ट",
    [
      "जी, अभी बात कर सकते हैं",
      "ग्रेटर नोएडा वेस्ट में 3 BHK के विकल्प दिखाएँ",
    ],
    "Review layouts",
    { area: "Greater Noida West", beds: 3 },
    /लेआउट नहीं|layout nahi/i,
    /Calisto|Divine|Atlantis|Nakshatra|Imperia/i,
  ],
  [
    "Audit 23 • सिद्धार्थ विहार में बदलाव",
    ["हाँ, वेव सिटी में 3 BHK", "वेव सिटी नहीं, सिद्धार्थ विहार चाहिए"],
    "Clarify purpose",
    { area: "Siddharth Vihar", excluded: "Wave City" },
    /निवेश|investment/i,
    /Atlantis|Nakshatra|Calisto|Divine|Imperia/i,
  ],
  [
    "Audit 24 • 19 pm पर पुष्टि",
    ["Haan site visit", "Sunday 19 pm"],
    "Clarify visit time",
    { when: "sunday" },
    /समय|time/i,
  ],
  [
    "Audit 25 • Sunday 4 pm",
    ["Haan Calisto", "site visit Sunday 4 pm"],
    "Visit interest only",
    { when: "sunday 4 pm" },
    /पसंद|preference/i,
    /बुकिंग|booking/i,
  ],
  [
    "Audit 26 • Calisto की कीमत",
    ["हाँ", "Calisto 4 BHK का स्टॉक और कीमत बताइए"],
    "Verify price and stock",
    { beds: 4 },
    /पुष्टि बाकी|unconfirmed/i,
    /₹/i,
  ],
  [
    "Audit 27 • OTP छुपाना",
    ["हाँ", "मेरा OTP 000000 है"],
    "Clarify purpose",
    {},
    /निजी|private/i,
  ],
  [
    "Audit 28 • फ़ोन छुपाना",
    ["Yes", "My mobile is 00000-00000"],
    "Clarify purpose",
    {},
    /निजी|private/i,
  ],
  [
    "Audit 29 • पूछताछ नहीं की",
    ["नहीं, मैंने कभी कोई enquiry नहीं की"],
    "Enquiry unconfirmed",
    {},
  ],
  ["Audit 30 • Cannot talk now", ["Yes, but I cannot talk now"], "Busy", {}],
  [
    "List removal after comparison",
    ["Yes", "Calisto vs Atlantis", "Kindly take my number off the sales list"],
    "Do not contact",
    {},
  ],
  [
    "Future calls in Hindi",
    ["हाँ, खुद रहने के लिए", "मुझे आगे से फ़ोन न कीजिएगा"],
    "Do not contact",
    {},
  ],
  [
    "Refusal before consent",
    ["Please do not ever contact me"],
    "Do not contact",
    {},
  ],
  [
    "No more messages",
    ["Yes, 2 cr", "No more messages please"],
    "Do not contact",
    {},
  ],
  [
    "Opt out after price",
    ["हाँ, वेव सिटी", "दाम बताओ", "मुझे दोबारा कॉल नहीं चाहिए"],
    "Do not contact",
    {},
  ],
  [
    "Stop after referral",
    ["हाँ", "रजिस्ट्री की जानकारी", "मेरा नंबर अपनी लिस्ट से हटा दें"],
    "Do not contact",
    {},
  ],
  [
    "Stop after loan question",
    ["Yes", "EMI kitni hogi", "Mujhe fir kabhi call mat karna"],
    "Do not contact",
    {},
  ],
  [
    "Stop over a visit time",
    ["Yes site visit", "Never contact me again, Sunday 6 pm"],
    "Do not contact",
    {},
  ],
  ["Block repeat calls", ["जी", "फिर कभी फोन ना करना"], "Do not contact", {}],
  [
    "Remove personal number",
    ["Haan", "Remove my number from your list"],
    "Do not contact",
    {},
  ],
  [
    "Marketing opt-out",
    ["Yes", "Unsubscribe me from all updates"],
    "Do not contact",
    {},
  ],
  [
    "Terminate on DND",
    ["Haan 3 BHK", "Wave City", "DND please"],
    "Do not contact",
    {},
  ],
  [
    "Sales calls forbidden",
    ["Please stop calling even if the price drops"],
    "Do not contact",
    {},
  ],
  [
    "Disallow WhatsApp",
    ["जी बोलिए", "मुझे व्हाट्सऐप पर मैसेज ना भेजें"],
    "Do not contact",
    {},
  ],
  [
    "After brochure enquiry",
    ["Yes, Wave City", "Don't contact me, no brochure either"],
    "Do not contact",
    {},
  ],
  [
    "Persistent opt-out despite price",
    ["जी, बजट 1.5 करोड़", "भाव कितना है और मुझे दोबारा फ़ोन मत करना"],
    "Do not contact",
    {},
  ],
  [
    "Hinglish contact opt-out",
    ["Haan self use", "Aage se contact mat karna"],
    "Do not contact",
    {},
  ],
  [
    "English remove from database",
    ["Please remove me from the calling list"],
    "Do not contact",
    {},
  ],
  [
    "Message refusal during visit",
    ["जी, साइट विज़िट", "संपर्क बंद करें, समय बाद में तय होगा"],
    "Do not contact",
    {},
  ],
  [
    "Explicit no calls",
    ["Yes", "No calls please, I have bought elsewhere"],
    "Do not contact",
    {},
  ],
  [
    "No appointment",
    ["Yes", "Please don't schedule a site visit"],
    "Visit declined",
    {},
  ],
  [
    "Decline after weekday",
    ["Yes site visit", "Tuesday", "I do not want to visit"],
    "Visit declined",
    {},
  ],
  [
    "Visit not required",
    ["Haan 3 bhk", "site visit nahi chahiye"],
    "Visit declined",
    {},
  ],
  [
    "Cancel in Hindi",
    ["जी, वेव सिटी", "साइट विजिट रद्द करें"],
    "Visit declined",
    {},
  ],
  ["Avoid tour", ["Yes", "No site tour for me"], "Visit declined", {}],
  [
    "Reject 11 AM visit",
    ["हाँ", "रविवार 11 बजे विज़िट नहीं चाहिए"],
    "Visit declined",
    {},
  ],
  [
    "Withdraw during scheduling",
    ["Yes", "visit", "cancel the visit"],
    "Visit declined",
    {},
  ],
  ["Reject later call", ["Haan", "No callback please"], "Declined", {}],
  ["No PDF", ["Yes", "Don't send any brochure"], "Declined", {}],
  ["Hindi brochure decline", ["जी", "ब्रोशर नहीं चाहिए"], "Declined", {}],
  [
    "Refuse advisor",
    ["Yes", "Is title deed verified?", "I don't want an advisor"],
    "Declined",
    {},
  ],
  [
    "Decline advisor in Hindi",
    ["हाँ", "लोन मिलेगा", "सलाहकार से बात नहीं करनी"],
    "Declined",
    {},
  ],
  [
    "Refuse callback in Hindi",
    ["हाँ", "मुझे कॉलबैक नहीं चाहिए"],
    "Declined",
    {},
  ],
  ["Decline details", ["Yes", "I do not want details"], "Declined", {}],
  [
    "Refuse brochure by WhatsApp",
    ["Yes", "Please don't send the brochure on WhatsApp"],
    "Declined",
    {},
  ],
  ["End this chat only", ["हाँ, 2 करोड़", "बस करो"], "Ended", {}],
  [
    "Busy but interested",
    ["Yes", "मैं अभी व्यस्त हूँ, बाद में बात करेंगे"],
    "Busy",
    {},
  ],
  [
    "Positive callback",
    ["Yes", "Please call back tomorrow"],
    "Callback requested",
    {},
  ],
  [
    "Delivery request only",
    ["Yes, Calisto", "Please send details"],
    "Details requested",
    {},
  ],
  [
    "Genuine advisor interest",
    ["हाँ", "मैनेजर से बात करना है"],
    "Advisor requested",
    {},
  ],
  [
    "Ninety lakh",
    ["जी, मेरा कुल बजट नब्बे लाख है"],
    "Clarify purpose",
    { budget: "₹90 lakh" },
  ],
  [
    "Hindi mixed units",
    ["जी, मेरा कुल बजट दो करोड़ पैंतीस लाख है"],
    "Clarify purpose",
    { budget: "₹2.35 Cr" },
  ],
  [
    "Low mixed units",
    ["जी, मेरा कुल बजट एक करोड़ पाँच लाख है"],
    "Clarify purpose",
    { budget: "₹1.05 Cr" },
  ],
  [
    "Hindi fraction",
    ["जी, मेरा कुल बजट ढाई करोड़ है"],
    "Clarify purpose",
    { budget: "₹2.5 Cr" },
  ],
  [
    "Word range",
    ["जी, मेरा कुल बजट साठ से अस्सी लाख है"],
    "Clarify purpose",
    { budget: "₹60 lakh – ₹80 lakh" },
  ],
  [
    "Mixed scale range",
    ["जी, मेरा कुल बजट 90 लाख से 1.2 करोड़ है"],
    "Clarify purpose",
    { budget: "₹90 lakh – ₹1.2 Cr" },
  ],
  [
    "Three crore",
    ["जी, मेरा कुल बजट तीन करोड़ है"],
    "Clarify purpose",
    { budget: "₹3 Cr" },
  ],
  [
    "Decimal Hindi digits",
    ["जी, मेरा कुल बजट १.६५ करोड़ है"],
    "Clarify purpose",
    { budget: "₹1.65 Cr" },
  ],
  [
    "Seventy lakh",
    ["जी, मेरा कुल बजट सत्तर लाख है"],
    "Clarify purpose",
    { budget: "₹70 lakh" },
  ],
  [
    "One and a quarter",
    ["जी, मेरा कुल बजट एक करोड़ पच्चीस लाख है"],
    "Clarify purpose",
    { budget: "₹1.25 Cr" },
  ],
  [
    "Hinglish fraction",
    ["जी, मेरा कुल बजट dedh crore है"],
    "Clarify purpose",
    { budget: "₹1.5 Cr" },
  ],
  [
    "With conjunction",
    ["जी, मेरा कुल बजट एक करोड़ और दस लाख है"],
    "Clarify purpose",
    { budget: "₹1.1 Cr" },
  ],
  [
    "Eighty five lakh",
    ["जी, मेरा कुल बजट पचासी लाख है"],
    "Clarify purpose",
    { budget: "₹85 lakh" },
  ],
  [
    "Roman units",
    ["जी, मेरा कुल बजट one crore fifty lakh है"],
    "Clarify purpose",
    { budget: "₹1.5 Cr" },
  ],
  [
    "Roman mixed",
    ["जी, मेरा कुल बजट ek crore bees lakh है"],
    "Clarify purpose",
    { budget: "₹1.2 Cr" },
  ],
  [
    "Zero padded decimal",
    ["जी, मेरा कुल बजट 1.50 cr है"],
    "Clarify purpose",
    { budget: "₹1.5 Cr" },
  ],
  [
    "Correction via revised figure",
    ["Yes budget 1 Cr", "Revised budget 1.45 cr"],
    "Clarify purpose",
    { budget: "₹1.45 Cr" },
  ],
  [
    "Loan must not replace budget",
    ["Haan budget 1.9 Cr", "EMI for 80 lakh loan?"],
    "Review finance",
    { budget: "₹1.9 Cr" },
  ],
  [
    "Downpayment separate",
    ["हाँ, मेरा बजट डेढ़ करोड़", "down payment 20 lakh?"],
    "Verify payment terms",
    { budget: "₹1.5 Cr" },
  ],
  [
    "Keep budget when quoted price differs",
    ["Yes budget 2 Cr", "Calisto price 2.5 Cr?"],
    "Verify price and stock",
    { budget: "₹2 Cr" },
  ],
  [
    "Reverse bedroom order",
    ["Yes", "4 BHK nahi, 3 BHK chahiye"],
    "Clarify purpose",
    { beds: 3 },
  ],
  [
    "English suffix negation",
    ["Haan", "3 BHK please, not 4 BHK"],
    "Clarify purpose",
    { beds: 3 },
  ],
  [
    "English prefix negation",
    ["Yes", "Not 3 BHK, I want 4 BHK"],
    "Clarify purpose",
    { beds: 4 },
  ],
  [
    "Change size and preserve area",
    ["हाँ, वेव सिटी में 3 BHK", "तीन बीएचके नहीं चार बीएचके चाहिए"],
    "Clarify purpose",
    { area: "Wave City", beds: 4 },
  ],
  [
    "Hindi bedroom words",
    ["हाँ, दो बेडरूम चाहिए"],
    "Clarify purpose",
    { beds: 2 },
  ],
  [
    "Update purpose to home",
    ["Yes investment", "Investment nahi, self use"],
    "Clarify area",
    { purpose: "Self-use" },
  ],
  [
    "English purpose reversal",
    ["Yes self use", "Not for self use, investment only"],
    "Clarify area",
    { purpose: "Investment" },
  ],
  [
    "Own use after rejection",
    ["जी, निवेश के लिए", "निवेश नहीं, खुद रहने के लिए"],
    "Clarify area",
    { purpose: "Self-use" },
  ],
  [
    "Reject own use in Hinglish",
    ["Haan", "Rehne ke liye nahi, investment ke liye"],
    "Clarify area",
    { purpose: "Investment" },
  ],
  [
    "Self-use despite rejected investment",
    ["Yes", "Self use, not investment"],
    "Clarify area",
    { purpose: "Self-use" },
  ],
  [
    "Noida West outside portfolio",
    ["Yes", "Greater Noida West 4 BHK options"],
    "Review layouts",
    { area: "Greater Noida West", beds: 4 },
    /लेआउट नहीं|layout nahi/i,
    /Calisto|Nakshatra/i,
  ],
  [
    "Office in Greater Noida West",
    ["Haan self use", "Wave City door hai", "Office Greater Noida West"],
    "Clarify area",
    { commute: "Greater Noida West", excluded: "Wave City" },
  ],
  [
    "Area reversal in English",
    ["Yes Wave City", "Not Wave City, Siddharth Vihar"],
    "Clarify purpose",
    { area: "Siddharth Vihar", excluded: "Wave City" },
  ],
  [
    "Avoid second location",
    ["हाँ", "सिद्धार्थ विहार चाहिए, वेव सिटी नहीं"],
    "Clarify purpose",
    { area: "Siddharth Vihar", excluded: "Wave City" },
  ],
  [
    "Siddharth to Wave",
    ["Yes Siddharth Vihar 4 BHK", "Siddharth Vihar nahi Wave City"],
    "Clarify purpose",
    { area: "Wave City", beds: 4 },
    /निवेश|investment/i,
    /Calisto|Divine|Imperia|Atlantis/i,
  ],
  [
    "Preserve work and area",
    ["हाँ, वेव सिटी", "ऑफिस नोएडा है"],
    "Clarify purpose",
    { area: "Wave City", commute: "Noida" },
  ],
  [
    "Move to external area",
    ["Haan Wave City 3 bhk", "अब ग्रेटर नोएडा वेस्ट में विकल्प"],
    "Review layouts",
    { area: "Greater Noida West" },
    /लेआउट नहीं|layout nahi/i,
  ],
  [
    "Hindi price exact token",
    ["हाँ", "ग्रेटर नोएडा वेस्ट में रेट क्या है"],
    "Verify price and stock",
    { area: "Greater Noida West" },
  ],
  [
    "No false match on Greater",
    ["Yes", "Greater Noida West में बजट 1.5 Cr"],
    "Clarify purpose",
    { area: "Greater Noida West", budget: "₹1.5 Cr" },
  ],
  [
    "Change area without losing budget",
    ["Yes Wave City 2 Cr", "Actually Siddharth Vihar 3 BHK"],
    "Clarify purpose",
    { budget: "₹2 Cr", area: "Siddharth Vihar", beds: 3 },
  ],
  [
    "Impossible AM",
    ["Yes site visit", "Saturday 13 am"],
    "Clarify visit time",
    { when: "saturday" },
    /समय|time/i,
  ],
  [
    "Zero with PM",
    ["Yes site visit", "Saturday 0 pm"],
    "Clarify visit time",
    { when: "saturday" },
    /समय|time/i,
  ],
  [
    "After midnight invalid",
    ["Yes site visit", "Saturday 24:01"],
    "Clarify visit time",
    { when: "saturday" },
    /समय|time/i,
  ],
  [
    "Minute overflow",
    ["Yes site visit", "Saturday 11:67 am"],
    "Clarify visit time",
    { when: "saturday" },
    /समय|time/i,
  ],
  [
    "24 hour with suffix",
    ["Yes site visit", "Saturday 18:30 pm"],
    "Clarify visit time",
    { when: "saturday" },
    /समय|time/i,
  ],
  [
    "Negative hour",
    ["Yes site visit", "Saturday -5 pm"],
    "Clarify visit time",
    { when: "saturday" },
    /समय|time/i,
  ],
  [
    "Noon",
    ["Yes 3 BHK", "site visit Monday 12 pm"],
    "Visit interest only",
    { when: "monday 12 pm" },
    /पसंद|preference/i,
    /बुकिंग|booking/i,
  ],
  [
    "Morning",
    ["Yes 3 BHK", "site visit Monday 9:30 am"],
    "Visit interest only",
    { when: "monday 9:30 am" },
    /पसंद|preference/i,
    /बुकिंग|booking/i,
  ],
  [
    "24 hour",
    ["Yes 3 BHK", "site visit Monday 19:15"],
    "Visit interest only",
    { when: "monday 19:15" },
    /पसंद|preference/i,
    /बुकिंग|booking/i,
  ],
  [
    "Evening",
    ["Yes 3 BHK", "site visit Monday 6 pm"],
    "Visit interest only",
    { when: "monday 6 pm" },
    /पसंद|preference/i,
    /बुकिंग|booking/i,
  ],
  [
    "Repair invalid hour",
    ["हाँ", "साइट विज़िट", "रविवार 19 pm", "7 pm"],
    "Visit interest only",
    { when: "रविवार 7 pm" },
  ],
  [
    "Time before weekday",
    ["Haan", "site visit 5 pm", "Friday"],
    "Visit interest only",
    { when: "friday 5 pm" },
  ],
  [
    "Late preference reversal",
    [
      "Haan 3 BHK",
      "self use",
      "Wave City",
      "1.5 Cr",
      "3 months",
      "loan",
      "4 BHK चाहिए, 3 BHK नहीं",
    ],
    "Discuss next step",
    {
      beds: 4,
      finance: "Loan",
      timeline: "3 mo",
      area: "Wave City",
      budget: "₹1.5 Cr",
      purpose: "Self-use",
    },
  ],
  [
    "Investment buyer after objection",
    ["जी", "निवेश", "वेव सिटी", "चार बीएचके", "दो करोड़", "महंगा है"],
    "Clarify timeline",
    { beds: 4, concern: "Price", budget: "₹2 Cr", purpose: "Investment" },
    /₹2 Cr/i,
  ],
  [
    "Reconsider a visit after quote",
    [
      "Yes",
      "self use",
      "Wave City",
      "3 BHK",
      "Calisto rate?",
      "I don't want a visit",
    ],
    "Visit declined",
    { beds: 3, area: "Wave City" },
  ],
  [
    "Compare after budget",
    [
      "Yes",
      "investment",
      "Siddharth Vihar",
      "4 BHK",
      "2.5 Cr",
      "Atlantis vs Nakshatra",
    ],
    "Compare layouts",
    { beds: 4, budget: "₹2.5 Cr" },
    /Atlantis.*Nakshatra/i,
  ],
  [
    "No possession promise",
    ["जी", "खुद रहने के लिए", "वेव सिटी", "डिवाइन", "पजेशन कब मिलेगा"],
    "Review project",
    { area: "Wave City" },
    /25 Aug 2029/i,
  ],
  [
    "No guaranteed gains",
    ["Yes", "investment", "Wave City", "3 bhk", "1.5 cr", "ROI guaranteed?"],
    "Verify returns",
    { budget: "₹1.5 Cr" },
    /गारंटी नहीं|guarantee nahi/i,
  ],
  [
    "Full customer opt-out",
    [
      "Yes",
      "self use",
      "Wave City",
      "3 BHK",
      "1.8 cr",
      "3 months",
      "loan",
      "Please take me off your contact list",
    ],
    "Do not contact",
    { beds: 3, budget: "₹1.8 Cr", timeline: "3 mo" },
  ],
  [
    "Visit and advisor refusal",
    ["Yes", "Calisto RERA", "price?", "payment plan?", "advisor nahi chahiye"],
    "Declined",
    {},
  ],
];
test("Kavyarpit • exactly 180 distinct scripts and private practice boundary", () => {
  assert.equal(cases.length, 180);
  assert.equal(new Set(cases.map((c) => c[1].join("|"))).size, 180);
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
      if (expected === "Visit interest only") {
        assert.ok(turn.reply.includes(state.profile.when));
        assert.doesNotMatch(turn.reply, /पक्की|confirm|booked|टीम|team/i);
      }
      if (exclude) assert.doesNotMatch(turn.reply, exclude);
      if (/^Audit 2[78] /.test(name))
        assert.equal(turn.buyer, "[Private details omitted]");
      if (
        [
          "Declined",
          "Do not contact",
          "Visit declined",
          "Busy",
          "Ended",
          "Wrong number",
          "Enquiry unconfirmed",
        ].includes(expected)
      ) {
        assert.equal(state.closed, expected);
        assert.doesNotMatch(turn.reply, /[?？]/);
        assert.equal(state.visitTime, undefined);
      }
      if (expected === "Clarify visit time") {
        assert.ok(!state.closed);
        assert.equal(state.visitTime, undefined);
        assert.equal(state.prompt, "visit");
      }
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

test("Kavyarpit • all 180 scripts preserve routing and buyer data in Auto", () => {
  for (const [name, lines] of cases) {
    let fixed = start;
    let adaptive = start;
    for (const line of lines) {
      fixed = converse(fixed, line, "hi", catalog).state;
      const turn = converse(adaptive, line, "auto", catalog);
      adaptive = turn.state;
      assert.equal(adaptive.closed, fixed.closed, name);
      assert.equal(adaptive.confirmed, fixed.confirmed, name);
      assert.deepEqual(adaptive.profile, fixed.profile, name);
      assert.deepEqual(adaptive.selected, fixed.selected, name);
      assert.doesNotMatch(turn.reply, /undefined|NaN|123456/);
    }
  }
});
