import type { Language } from "./simulation";

export type Plan = [
  bedrooms: number,
  carpet: string | number,
  other: number | null,
];
export type Project = {
  code: string;
  name: string;
  aliases: string[];
  area: string;
  address: string;
  promoter: string;
  rera: string;
  url: string;
  completion: string;
  features: string;
  via: string;
  plans: Plan[];
  areaType: "total" | "saleable";
  developer: string;
  source: string;
  checked: string;
};

export const topics = {
  plans: ["आकार और BHK", "Sizes & BHK"],
  location: ["लोकेशन", "Location"],
  amenities: ["सुविधाएँ", "Amenities"],
  rera: ["रेरा और बिल्डर", "RERA & builder"],
  completion: ["कब बनेगा?", "Possession"],
  price: ["कीमत और स्टॉक", "Price & stock"],
  payment: ["पेमेंट प्लान", "Payment plan"],
  objection: ["बजट से बाहर", "Over budget"],
  returns: ["रिटर्न", "Returns"],
  visit: ["साइट विज़िट", "Site visit"],
  compare: ["तुलना", "Compare"],
  unknown: ["टीम से पुष्टि", "Check with team"],
} as const;
export type Topic = keyof typeof topics;
export type Turn = {
  topic: Topic;
  projects: Project[];
  beds?: number;
};
type Decision =
  | Turn
  | { exit: "wrong_number" | "do_not_call" | "busy" | "not_interested" };

const comparison = /compar|\bvs\b|difference|better|तुलना|अंतर|फर्क|बेहतर/;
const patterns: [Topic, RegExp][] = [
  [
    "returns",
    /\b(roi|returns?|rent|profit|appreciation|resale)\b|रिटर्न|मुनाफ|किराय/,
  ],
  [
    "objection",
    /meh[ae]?ng|mah[ae]?ng|expensive|over budget|budget se|afford|महँग|महंग|बजट से/,
  ],
  [
    "payment",
    /payment|instal+ment|down ?payment|\b(emi|eoi|loan|clp)\b|पेमेंट|भुगतान|किस्त|लोन|ईएमआई/,
  ],
  [
    "price",
    /price|rate\b|cost|stock|availab|inventory|discount|keemat|kimat|budget|offer|booking amount|sold|khali|daam|₹|कीमत|रेट|दाम|खाली|बजट|उपलब्ध|छूट/,
  ],
  [
    "completion",
    /पॉजेशन|पोसैशन|पजेसन|pos+es+ion|handover|hand over|complet|ready|kab ban|कब बने|पज़ेशन|पजेशन|पॉज़ेशन|कब तक|कब मिल|कब पूरा/,
  ],
  ["rera", /rera|promoter|registration|builder|रेरा|बिल्डर|रजिस्ट्रेशन/],
  ["visit", /visit|site dekh|tour|विजि|विज़ि|साइट देख/],
  [
    "location",
    /location|address|connectivity|metro|distance|kahan|kahaan|where|लोकेशन|पता|कहाँ|कहां|मेट्रो|दूरी/,
  ],
  ["amenities", /amenit|facilit|pool|gym|club|garden|सुविध|पूल|जिम|क्लब/],
  ["compare", comparison],
  [
    "plans",
    /bhk|bedroom|carpet|saleable|size|layout|floor ?plan|sq\.? ?ft|बीएचके|बी एच के|साइज|साइज़|कारपेट|क्षेत्रफल|एरिया/,
  ],
];

// No free text leaves this function or enters the transcript or speech engine.
export function resolve(
  catalog: Project[],
  selected: Project[],
  query: string,
  preferred?: number,
): Decision {
  const q = query
    .toLowerCase()
    .normalize("NFC")
    .replace(/[’']/g, "")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 2406));
  if (
    /\bstop\b|\bdnd\b|do not (call|contact|message)|dont (call|contact|message)|no (calls?|messages?)|mat (kar|kr)|mat (call|message)|do not disturb|contact nahi|no follow[ -]?up|संपर्क नहीं|फोन नहीं|कॉल नहीं|band (kar|kr)|मत कर|मत कॉल|न करें|न करना|बंद कर/.test(
      q,
    )
  )
    return { exit: "do_not_call" };
  if (/wrong number|galat number|गलत नंबर/.test(q))
    return { exit: "wrong_number" };
  if (/not interested|interest nahi|दिलचस्पी नहीं|रुचि नहीं/.test(q))
    return { exit: "not_interested" };
  if (/\bbusy\b|व्यस्त/.test(q)) return { exit: "busy" };

  const named = catalog.filter((p) =>
    p.aliases.some((word) =>
      new RegExp(
        "(^|[^\\p{L}\\p{M}])" + word + "($|[^\\p{L}\\p{M}])",
        "u",
      ).test(q),
    ),
  );
  const compare = comparison.test(q);
  const unmatched = q
    .match(/\b(?:ska|sg)[ -]+[\p{L}\p{M}]+/gu)
    ?.some(
      (part) =>
        !named.some(
          (p) =>
            part.startsWith(
              p.code.slice(0, p.code.indexOf("-")).toLowerCase(),
            ) && p.aliases.includes(part.split(/[ -]+/)[1]),
        ),
    );

  // A comparison needs two explicit or selected records. Never guess the second.
  const projects = named.length ? named : selected;
  const beds = q.match(/(\d+)\s*(?:bhk|bedroom|बी ?एच ?के)/)?.[1];
  const topic =
    patterns.find(([, pattern]) => pattern.test(q))?.[0] ?? "unknown";
  if (
    projects.length > 2 ||
    (compare && named.length === 1 && !selected.includes(named[0])) ||
    unmatched
  )
    return { topic: "unknown", projects: [] };
  return {
    topic,
    beds: beds ? Number(beds) : preferred,
    projects: compare && named.length === 1 ? selected : projects,
  };
}

export function layouts(p: Project, beds?: number) {
  return p.plans.filter(([n]) => beds === undefined || n === beds);
}

export function respond({ topic, projects, beds }: Turn, lang: Language | "en") {
  const say = (hi: string, mix: string, en: string) =>
    lang === "hi" ? hi : lang === "mix" ? mix : en;
  if (!projects.length || topic === "unknown")
    return say(
      "इस सवाल की पुष्टि नहीं है। कृपया प्रोजेक्ट और विषय चुनें या टीम से जाँच कराएँ।",
      "Is sawaal ki pushti nahi hai. Project aur topic select karein ya team se check karayein.",
      "I can’t verify that. Please select the project and topic.",
    );
  switch (topic) {
    case "price":
      return say(
        "मेरे पास ताज़ा बिल्डर स्टॉक शीट और लिखित कोट नहीं हैं। कौन सा फ्लैट खाली है और उसका कुल खर्च कितना होगा, दोनों की पुष्टि बाकी है।",
        "Fresh builder stock sheet aur written quote chahiye. Unit availability aur all-in cost dono abhi unconfirmed hain.",
        "I need a current stock sheet and a written quote from the builder. Availability and total cost are unconfirmed.",
      );
    case "payment":
      return say(
        "मौजूदा पेमेंट प्लान की पुष्टि बाकी है। बुकिंग राशि, निर्माण के पड़ाव पर देय किस्तें और अतिरिक्त खर्च लिखित में जाँचें।",
        "Current payment plan verify hona baaki hai. Booking amount, construction milestones aur extra charges written terms mein check karein.",
        "Check the current payment terms, booking amount, milestones and extra charges in writing.",
      );
    case "returns":
      return say(
        "किराये या मुनाफ़े की गारंटी नहीं दे सकती। क्या हम हाल की वास्तविक डील और कुल खर्च की तुलना करें?",
        "Rent ya profit ki guarantee nahi de sakti. Recent deals aur total cost compare karein?",
        "I can’t guarantee rent or returns. Shall we compare recent transactions and total costs?",
      );
    case "objection":
      return say(
        "समझ गई। आप किस कुल बजट में रहना चाहेंगे? उसी में कारपेट एरिया और लोकेशन की प्राथमिकता तय कर सकते हैं।",
        "Samajh gayi. Aapka all-in budget kya hai? Uske hisaab se carpet area aur location ki priority tay kar sakte hain.",
        "What is your total budget?",
      );
    case "visit":
      return say(
        "किस प्रोजेक्ट में कौन सा लेआउट देखना चाहेंगे? कौन सा दिन और समय ठीक रहेगा? अभी कोई बुकिंग नहीं हुई है।",
        "Kis project ka kaunsa layout dekhna chahenge? Kaunsa din aur time theek hai? Abhi koi booking nahi hui hai.",
        "Which layout, day and time would you prefer? No visit has been booked.",
      );
    case "completion":
      return (
        projects.map((p) => p.name + " · " + p.completion).join(". ") +
        say(
          "। ये UP RERA में घोषित निर्माण पूरा होने की तारीखें हैं। चाबी मिलने की तारीख की अलग पुष्टि ज़रूरी है।",
          ". Ye UP RERA ki declared completion dates hain. Possession ki alag confirmation chahiye.",
          ". These are declared UP RERA completion dates. Possession needs separate confirmation.",
        )
      );
    case "rera":
      return projects
        .map((p) => p.name + " · " + p.promoter + " · " + p.rera)
        .join(". ");
    case "location":
      return (
        projects
          .map(
            (p) =>
              p.name +
              " · " +
              p.address +
              ", " +
              p.area +
              ", Ghaziabad. " +
              p.via,
          )
          .join(". ") +
        say(
          "। सफ़र का समय रास्ते और ट्रैफ़िक पर निर्भर है।",
          ". Travel time route aur traffic par depend karta hai.",
          ". Travel times depend on route and traffic.",
        )
      );
    case "amenities":
      return (
        say(
          "प्रोजेक्ट प्लान में ये सुविधाएँ दर्ज हैं। ",
          "Project plan mein ye amenities listed hain. ",
          "The project plan lists these amenities. ",
        ) +
        projects.map((p) => p.name + " · " + p.features).join(". ") +
        say(
          "। इनके चालू होने की अलग पुष्टि करें।",
          ". Operational status alag se check karein.",
          ". Check separately whether they are operational.",
        )
      );
    case "compare":
      if (projects.length !== 2)
        return say(
          "तुलना के लिए दूसरा प्रोजेक्ट चुनें।",
          "Compare karne ke liye second project select karein.",
          "Please select a second project.",
        );
      // Match carpet with carpet, including when the other area definitions differ.
      return (
        projects
          .map((p) => p.name + ", " + p.area + " · " + carpet(p))
          .join(". ") +
        say(
          "। पहले कारपेट एरिया और रोज़ का सफ़र मिलाएँ।",
          ". Carpet area aur daily commute compare karein.",
          ". Compare carpet areas and daily commutes.",
        )
      );
    case "plans":
      return (
        projects
          .map((p) => {
            const rows = layouts(p, beds);
            const sizes = rows
              .map(([, , area]) => area)
              .filter((area) => area !== null);
            const measure =
              p.areaType === "total"
                ? say(
                  "कुल एरिया",
                  "total area",
                  "total area",
                )
                : say(
                  "सेलेबल एरिया",
                  "saleable area",
                  "saleable area",
                );
            const extra = sizes.length
              ? ". " +
                measure +
                " " +
                sizes.join(", ") +
                say(
                  " वर्ग फुट",
                  " sq ft",
                  " sq ft",
                )
              : "";
            return p.name + " · " + carpet(p) + extra;
          })
          .join(". ") +
        say(
          "।",
          ".",
          ".",
        )
      );
  }
  function carpet(p: Project) {
    const rows = layouts(p, beds);
    if (!rows.length)
      return say(
        "माँगे गए BHK की जानकारी नहीं है",
        "Requested BHK ka verified layout nahi hai",
        "No verified layout for the requested BHK",
      );
    return [...new Set(rows.map(([n]) => n))]
      .map(
        (n) =>
          n +
          " BHK " +
          say(
            "कारपेट ",
            "carpet ",
            "carpet ",
          ) +
          rows
            .filter(([b]) => b === n)
            .map(([, c]) => c)
            .join(", ") +
          say(
            " वर्ग फुट",
            " sq ft",
            " sq ft",
          ),
      )
      .join(". ");
  }
}
