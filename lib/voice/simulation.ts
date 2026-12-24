// Local practice rubric v1. Intentionally independent of live provider and CRM state.
export type Language = "hi" | "mix";
type Copy = [string, string];
type Choice = { key: string; label: Copy; points: number };
type Step = { title: string; ask: Copy; options: Choice[] };
const option = (key: string, points: number, hi: string, mix = hi): Choice => ({
  key,
  points,
  label: [hi, mix],
});
export const steps: Step[] = [
  {
    title: "Enquiry",
    ask: [
      "नमस्ते, मैं {org} की सेल्स असिस्टेंट सिया हूँ। यह एक ऑटोमेटेड कॉल है। क्या आपने प्रॉपर्टी के लिए पूछा था और अभी दो मिनट बात कर सकते हैं?",
      "Namaste, main {org} ki Sales Assistant Siya hoon. Yeh ek automated call hai. Kya aapne property ki enquiry ki thi aur abhi do minute baat kar sakte hain?",
    ],
    options: [
      option(
        "confirmed",
        10,
        "हाँ, अभी बात कर सकते हैं",
        "Yes, abhi baat kar sakte hain",
      ),
      option("not_recalled", 3, "मुझे याद नहीं", "Mujhe yaad nahi"),
    ],
  },
  {
    title: "Budget",
    ask: [
      "कुल कितने तक का घर या प्रॉपर्टी देख रहे हैं? मोटा अंदाज़ा भी चलेगा।",
      "Property ka total budget approx kitna hai? Ek range bhi theek hai.",
    ],
    options: [
      option("below_75_lakh", 10, "₹75 लाख से कम", "Below ₹75 lakh"),
      option(
        "75_lakh_to_1_crore",
        16,
        "₹75 लाख से ₹1 करोड़ तक",
        "₹75 lakh to ₹1 crore",
      ),
      option(
        "1_to_1_5_crore",
        20,
        "₹1 करोड़ से ऊपर, ₹1.5 करोड़ तक",
        "Over ₹1 crore to ₹1.5 crore",
      ),
      option("above_1_5_crore", 20, "₹1.5 करोड़ से ज़्यादा", "Above ₹1.5 crore"),
      option("undecided", 5, "अभी तय नहीं", "Not decided"),
    ],
  },
  {
    title: "Timeline",
    ask: ["कब तक खरीदना चाहेंगे?", "Kab tak purchase karna chahenge?"],
    options: [
      option("within_30_days", 25, "30 दिन के अंदर", "Within 30 days"),
      option(
        "one_to_three_months",
        20,
        "30 दिन बाद से 3 महीने तक",
        "After 30 days, up to 3 months",
      ),
      option(
        "three_to_six_months",
        14,
        "3 से ज़्यादा, 6 महीने तक",
        "Over 3 to 6 months",
      ),
      option("above_six_months", 8, "6 महीने बाद", "After 6 months"),
      option("just_exploring", 3, "अभी बस देख रहा हूँ", "Just exploring"),
    ],
  },
  {
    title: "Purpose",
    ask: [
      "अपने रहने के लिए देख रहे हैं या निवेश के लिए?",
      "Khud rehne ke liye dekh rahe hain ya investment ke liye?",
    ],
    options: [
      option("self_use", 10, "खुद रहने के लिए", "Self use"),
      option("investment", 10, "निवेश", "Investment"),
      option("both", 10, "दोनों", "Both"),
      option("undecided", 4, "तय नहीं", "Not sure"),
    ],
  },
  {
    title: "Property",
    ask: [
      "किस तरह की प्रॉपर्टी पसंद करेंगे?",
      "Kaunsi property type pasand karenge?",
    ],
    options: [
      ...["2", "3", "4"].map((n) => option(n + "_bhk", 5, n + " BHK")),
      option("villa", 5, "विला", "Villa"),
      option("plot", 5, "प्लॉट", "Plot"),
      option("commercial", 5, "कमर्शियल", "Commercial"),
      option("undecided", 2, "अभी खुला है", "Open to options"),
    ],
  },
  {
    title: "Finance",
    ask: [
      "अगर बताना चाहें, क्या होम लोन की ज़रूरत होगी?",
      "Agar comfortable hain, kya loan ki zaroorat hogi?",
    ],
    options: [
      option("loan_required", 5, "लोन चाहिए", "Loan required"),
      option("partially_financed", 5, "कुछ हिस्सा लोन", "Partial loan"),
      option("self_funded", 5, "खुद भुगतान करूँगा", "Self funded"),
      option("undecided", 2, "अभी नहीं बताना", "Prefer not to say"),
    ],
  },
  {
    title: "Next step",
    ask: [
      "आगे क्या पसंद करेंगे? साइट देखना, किसी से बात करना, सिर्फ़ जानकारी लेना या अभी कुछ नहीं?",
      "Next step kya pasand karenge? Visit, agent se baat, sirf details ya abhi kuch nahi?",
    ],
    options: [
      option("site_visit", 25, "साइट देखना चाहूँगा", "Interested in a site visit"),
      option("agent_callback", 20, "एजेंट से बात करनी है", "Agent callback"),
      option("send_details", 12, "सिर्फ़ जानकारी चाहिए", "Details only"),
      option("not_now", 5, "अभी कुछ नहीं", "Nothing right now"),
    ],
  },
];
export const exits = [
  option("busy", 0, "अभी व्यस्त हूँ", "Busy right now"),
  option("not_interested", 0, "दिलचस्पी नहीं है", "Not interested"),
  option("wrong_number", 0, "गलत नंबर", "Wrong number"),
  option("do_not_call", 0, "दोबारा संपर्क न करें", "Do not contact"),
];
type Result = { label: string; next: string; tip: string; close: Copy };
const outcomes: Record<string, Result> = {
  do_not_call: {
    label: "Do not contact",
    next: "Suppress all outreach. No follow-up.",
    tip: "Acknowledge once. Do not ask why or suggest another channel.",
    close: [
      "जी, आपकी इच्छा का सम्मान करते हुए यहीं रुकती हूँ। धन्यवाद।",
      "Ji, aapki request samajh gayi. Yahin rukti hoon. Thank you.",
    ],
  },
  wrong_number: {
    label: "Wrong number",
    next: "Stop contact. Flag the number for internal verification.",
    tip: "Do not mention the buyer’s name, budget or property.",
    close: [
      "गलती के लिए माफ़ कीजिए। यहीं रुकती हूँ।",
      "Sorry, galat number lag gaya. Yahin rukti hoon.",
    ],
  },
  not_recalled: {
    label: "Enquiry unclear",
    next: "Check enquiry source and permission internally. No outreach.",
    tip: "Pause before asking personal questions. A vague recollection is insufficient.",
    close: [
      "कोई बात नहीं। हम पहले अपनी जानकारी जाँचेंगे। धन्यवाद।",
      "Koi baat nahi. Hum pehle apni information check karenge. Thank you.",
    ],
  },
  busy: {
    label: "Busy",
    next: "End here. No automatic retry or message.",
    tip: "Respect the interruption. Do not assume a callback time.",
    close: [
      "बिल्कुल, अभी यहीं रुकते हैं। धन्यवाद।",
      "Bilkul, abhi yahin rukte hain. Thank you.",
    ],
  },
  not_interested: {
    label: "Declined",
    next: "Close this enquiry. No follow-up.",
    tip: "Accept the first refusal, even after strong buying signals.",
    close: [
      "समझ गई। इस पूछताछ पर यहीं रुकते हैं। धन्यवाद।",
      "Samajh gayi. Is enquiry par yahin rukte hain. Thank you.",
    ],
  },
  not_now: {
    label: "On hold",
    next: "Wait for the buyer to request a next step.",
    tip: "Avoid proposing a date when the buyer has asked to pause.",
    close: [
      "ठीक है, फिलहाल आगे कुछ तय नहीं करते हैं। धन्यवाद।",
      "Theek hai, abhi kuch schedule nahi karte. Thank you.",
    ],
  },
  send_details: {
    label: "Details only",
    next: "Confirm channel and permission before sharing details. No visit.",
    tip: "Ask which information matters most. Never assume WhatsApp consent.",
    close: [
      "जी, केवल जानकारी। आपको किस माध्यम से जानकारी लेना पसंद है?",
      "Ji, sirf details. Aapko kis channel par details chahiye?",
    ],
  },
  agent_callback: {
    label: "Callback requested",
    next: "Confirm a convenient time and call permission with the buyer.",
    tip: "Repeat the agreed time in IST before arranging a callback.",
    close: [
      "जी, एजेंट से बात करने के लिए कौन सा समय ठीक रहेगा?",
      "Ji, agent se baat karne ka kaunsa time convenient hai?",
    ],
  },
  site_visit: {
    label: "Visit interest",
    next: "Confirm project, day and time with the buyer before booking.",
    tip: "Confirm availability with a person. Avoid promising a slot.",
    close: [
      "ज़रूर। किस प्रोजेक्ट की विज़िट और किस दिन की बात करें?",
      "Zaroor. Kis project aur kis din ki visit discuss karein?",
    ],
  },
};
export const copy = (pair: Copy, lang: Language) => pair[lang === "hi" ? 0 : 1];
export function question(
  i: number,
  lang: Language,
  org: string,
  answers: string[],
) {
  const prefix =
    i === 2 && answers[1] === "undecided"
      ? copy(
          [
            "कोई बात नहीं, बजट बाद में तय कर सकते हैं। ",
            "Koi baat nahi, budget baad mein decide kar sakte hain. ",
          ],
          lang,
        )
      : "";
  return prefix + copy(steps[i].ask, lang).replace("{org}", () => org);
}
export function simulate(answers: string[]) {
  const rows: Choice[] = [];
  let outcome: Result | null = null;
  for (const key of answers) {
    if (outcome || rows.length >= steps.length) throw Error("Session closed");
    const answer = [...steps[rows.length].options, ...exits].find(
      (o) => o.key === key,
    );
    if (!answer) throw Error("Invalid practice response");
    rows.push(answer);
    if (Object.hasOwn(outcomes, key)) outcome = outcomes[key];
  }
  const points = rows.reduce((n, r) => n + r.points, 0);
  const last = answers.at(-1);
  const blocked = last === "do_not_call" || last === "wrong_number";
  const qualified =
    !!outcome &&
    !blocked &&
    last !== "not_interested" &&
    last !== "busy" &&
    rows.length === steps.length;
  const band = blocked
    ? "Stop"
    : last === "not_interested"
      ? "Declined"
      : !outcome
        ? "In progress"
        : !qualified
          ? "Review"
          : points >= 75
            ? "Hot"
            : points >= 45
              ? "Warm"
              : "Cold";
  const tips = [];
  if (outcome) tips.push(outcome.tip);
  if (answers[1] === "undecided")
    tips.push(
      "Offer a broad price range later. Avoid pushing for a fixed budget.",
    );
  if (answers[2] === "just_exploring")
    tips.push(
      "Keep the conversation exploratory. Avoid urgency or scarcity claims.",
    );
  if (answers[5] === "undecided")
    tips.push("Respect privacy. Skip loan details and document requests.");
  return {
    rows,
    points,
    outcome,
    band,
    tips,
    visit: last === "site_visit",
    answered: rows.filter((r) => !exits.includes(r)).length,
  };
}
const ready = [
  "confirmed",
  "1_to_1_5_crore",
  "within_30_days",
  "self_use",
  "3_bhk",
  "loan_required",
];
export const examples = [
  { name: "Visit ready", answers: [...ready, "site_visit"] },
  { name: "Details only", answers: [...ready, "send_details"] },
  {
    name: "Callback",
    answers: [
      "confirmed",
      "below_75_lakh",
      "above_six_months",
      "investment",
      "plot",
      "self_funded",
      "agent_callback",
    ],
  },
  {
    name: "Exploring",
    answers: [
      "confirmed",
      "undecided",
      "just_exploring",
      "undecided",
      "undecided",
      "undecided",
      "not_now",
    ],
  },
  { name: "Late refusal", answers: [...ready, "not_interested"] },
  { name: "Busy", answers: ["confirmed", "busy"] },
  { name: "Wrong number", answers: ["wrong_number"] },
  {
    name: "Opt-out",
    answers: ["confirmed", "75_lakh_to_1_crore", "do_not_call"],
  },
  { name: "Unknown enquiry", answers: ["not_recalled"] },
];
