import {
  layouts,
  resolve,
  respond,
  type Project,
  type Turn,
} from "./project-knowledge";
import { adapt, address, defaults, type Style, type Locale } from "./adaptive";

// In-memory rehearsal only. No raw text in the buyer profile, no provider actions.
export type Profile = {
  budget?: string;
  beds?: number;
  area?: string;
  purpose?: string;
  timeline?: string;
  finance?: string;
  concern?: string;
  excluded?: string;
  when?: string;
  commute?: string;
};
export type Session = {
  style?: Style;
  skipped?: string[];
  confirmed: boolean;
  profile: Profile;
  selected: Project[];
  closed?: string;
  next: string;
  prompt?: string;
  visitDay?: string;
  visitTime?: string;
};
export const start: Session = {
  confirmed: false,
  profile: {},
  selected: [],
  next: "Confirm enquiry",
};
export type Exchange = { state: Session; buyer: string; reply: string };
function questions(style: Style) {
  const choose = (neutral: string, masculine: string, feminine: string) =>
    style.form === "neutral" ? neutral : style.form === "feminine" ? feminine : masculine;
  const prompts: Record<string, [string, string, string]> = {
    purpose: [
      choose("घर अपने रहने के लिए चाहिए या निवेश के लिए?", "घर अपने रहने के लिए देख रहे हैं या निवेश के लिए?", "घर अपने रहने के लिए देख रही हैं या निवेश के लिए?"),
      choose("Ghar khud rehne ke liye chahiye ya investment ke liye?", "Khud rehne ke liye dekh rahe hain ya investment ke liye?", "Khud rehne ke liye dekh rahi hain ya investment ke liye?"),
      "Is this for your own use or an investment?",
    ],
    area: [
      choose("आपको किस लोकेशन में घर चाहिए?", "आप किस लोकेशन में घर देख रहे हैं?", "आप किस लोकेशन में घर देख रही हैं?"),
      choose("Kaunsi location pasand hai?", "Aap kis location mein dekh rahe hain?", "Aap kis location mein dekh rahi hain?"),
      "Which location would you prefer?",
    ],
    beds: ["कितने BHK का घर चाहिए?", "Kitne BHK ka ghar chahiye?", "How many bedrooms do you need?"],
    budget: [
      choose("आपका कुल बजट कितना है?", "कुल कितना बजट रखना चाहेंगे?", "कुल कितना बजट रखना चाहेंगी?"),
      choose("Aapka all-in budget kya hai?", "Kitna total budget rakhna chahenge?", "Kitna total budget rakhna chahengi?"),
      "What’s your budget including all charges?",
    ],
    timeline: ["कब तक घर लेने का प्लान है?", "Kab tak khareedne ka plan hai?", "When do you plan to buy?"],
    next: ["पहले लेआउट देखें या साइट विज़िट पर बात करें?", "Pehle layout dekhein ya site visit par baat karein?", "Shall we discuss layouts or a site visit?"],
    commute: ["रोज़ किस इलाके तक आना-जाना होगा?", "Roz kis area tak aana-jaana hoga?", "Where do you commute to each day?"],
    visit: [
      choose("कौन सा दिन ठीक रहेगा?", "आप कब आ सकते हैं?", "आप कब आ सकती हैं?"),
      choose("Kaunsa din theek hai?", "Aap kab aa sakte hain?", "Aap kab aa sakti hain?"),
      "Which day would suit you?",
    ],
    hour: [
      choose("कौन सा समय ठीक रहेगा?", "किस समय आना चाहेंगे?", "किस समय आना चाहेंगी?"),
      choose("Kaunsa time theek hai?", "Kab aana chahenge?", "Kab aana chahengi?"),
      "What time suits you?",
    ],
  };
  return prompts;
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[’']/g, "")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/\s+/g, " ")
    .trim();
// Interpret number words only beside a money unit or a bedroom count.
const numberWords = new Map<string, number>(
  (
    "एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस " +
    "इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस " +
    "इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ " +
    "इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी अस्सी " +
    "इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे सौ"
  )
    .normalize("NFC")
    .split(" ")
    .map((word, i) => [word, i + 1]),
);
for (const [word, value] of Object.entries({
  पांच: 5,
  छः: 6,
  पन्द्रह: 15,
  पैंतिस: 35,
  पचहतर: 75,
  डेढ़: 1.5,
  डेढ: 1.5,
  ढाई: 2.5,
  सवा: 1.25,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  char: 4,
  dedh: 1.5,
  derh: 1.5,
  dhai: 2.5,
  sawa: 1.25,
  bees: 20,
  pachis: 25,
  pachchees: 25,
  pachas: 50,
  pachaas: 50,
  pachhattar: 75,
  assi: 80,
  nabbe: 90,
}))
  numberWords.set(word.normalize("NFC"), value);
function numbers(s: string) {
  return s.replace(/[\p{L}\p{M}]+/gu, (word) =>
    String(numberWords.get(word) ?? word),
  );
}
const units = "crores?|cr|karod|करोड़|करोड|lakhs?|lacs?|लाख";
function budget(q: string) {
  if (
    /(?:\bemi\b|salary|किस्त|down ?payment|booking amount|income|\brent\b|किराया|कमाई|वेतन|लोन राशि|loan amount)/.test(
      q,
    )
  )
    return;
  const s = numbers(q);
  const value = String.raw`(\d+(?:\.\d+)?)\s*`;
  const unit = "(" + units + ")(?![\\p{L}\\p{M}])";
  const crore = (u: string) => /^(?:cr|karod|करो)/.test(u);
  const money = (n: number, u: string) =>
    "₹" + n + (crore(u) ? " Cr" : " lakh");
  const range = s.match(
    new RegExp(
      value + "(?:" + unit + ")?\\s*(?:to|से|se|[-–])\\s*" + value + unit,
      "u",
    ),
  );
  if (range) {
    const [, low, first, high, second] = range;
    const from = first || second;
    if (
      +low <= 0 ||
      +low * (crore(from) ? 100 : 1) > +high * (crore(second) ? 100 : 1)
    )
      return;
    return money(+low, from) + " – " + money(+high, second);
  }
  // Do not silently keep just the crore portion of a partly understood amount.
  if (
    /(?:करोड़|करोड|\bcrore|\bcr)\s+(?:और |and )?[\p{L}\p{M}]+\s*(?:लाख|lakh|lac)/u.test(
      s,
    )
  )
    return;
  const amounts = [...s.matchAll(new RegExp(value + unit, "gu"))];
  if (!amounts.length) return;
  if (amounts.length === 2) {
    const [a, b] = amounts;
    const join = s.slice((a.index ?? 0) + a[0].length, b.index);
    if (crore(a[2]) && !crore(b[2]) && /^\s*(?:और|and)?\s*$/.test(join)) {
      if (!Number.isInteger(+a[1]) || +b[1] >= 100) return;
      return money((+a[1] * 100 + +b[1]) / 100, "cr");
    }
  }
  if (
    amounts.length > 1 &&
    !/नहीं|nahi|instead|actually|अब|ab |revised/.test(s)
  )
    return;
  const chosen = amounts.filter((m) => !rejected(s, m));
  if (!chosen.length) return;
  const last = chosen[chosen.length - 1];
  if (+last[1] > 0) return money(+last[1], last[2]);
}

// Negation belongs to the adjacent choice, not to the entire buyer message.
function rejected(q: string, m: RegExpMatchArray) {
  const i = m.index ?? 0;
  const before = q.slice(0, i);
  const after = q.slice(i + m[0].length);
  return (
    /(?:\bnot(?: for)?|\bavoid|\binstead of|\bno)\s+$/u.test(before) ||
    /^\s*(?:(?:के लिए|के लिये|मुझे|बिल्कुल|पसंद|बिलकुल)\s*)?(?:नहीं|नही|ना चाहिए|nahi\b|nahin\b|nhi\b|pasand nahi|की जगह)/u.test(
      after,
    )
  );
}
const areaNames: [RegExp, string][] = [
  [/\bgreater noida west\b|ग्रेटर नोएडा वेस्ट/, "Greater Noida West"],
  [/\bwave(?: city)?\b|वेव(?: सिटी)?/, "Wave City"],
  [/\bsidd?harth? vihar\b|सिद्धार्थ विहार/, "Siddharth Vihar"],
  [/\bnoida\b|नोएडा/, "Noida"],
  [/\bdelhi\b|दिल्ली/, "Delhi"],
  [/\bgurugram\b|\bgurgaon\b|गुरुग्राम/, "Gurugram"],
];
const areaPattern = new RegExp(
  areaNames.map(([r]) => r.source).join("|"),
  "gu",
);
function locations(q: string, p: Profile, commuting: boolean) {
  const matches = [...q.matchAll(areaPattern)].map((m) => ({
    area: areaNames.find(([r]) => r.test(m[0]))![1],
    avoid:
      rejected(q, m) ||
      /^\s*(?:बहुत |बहुत ही |बहुत ज्यादा |bahut |too |is |काफी )?(?:door\b|duur\b|दूर|far\b)/.test(
        q.slice((m.index ?? 0) + m[0].length),
      ),
  }));
  if (!matches.length || /compare|\bvs\b|तुलना/.test(q)) return;
  if (commuting || /office|ऑफिस|काम पर|commute/.test(q)) {
    p.commute = matches[matches.length - 1].area;
    return;
  }
  const positive = matches.filter((m) => !m.avoid);
  for (const m of matches)
    if (m.avoid) {
      p.excluded = m.area;
      if (p.area === m.area) delete p.area;
    }
  if (positive.length === 1 && !/location|address|कहाँ|kahan/.test(q)) {
    p.area = positive[0].area;
    if (p.excluded === p.area) delete p.excluded;
  }
}
// Defer just the unanswered field. A volunteered value always takes precedence.
const uncertain = /अभी साफ़? नहीं|निश्चित नहीं|अभी सोचा नहीं|फिक्स नहीं|डिसाइड नहीं|पक्का नहीं|छोड़ दीजिए|रहने दीजिए|मत पूछिए|baad me bata|tay nahi|fix nahi|not comfortable|not sharing|पता नहीं|मालूम नहीं|तय नहीं|अभी तय नहीं|बाद में बता|बताना नहीं|नहीं बताना|अभी नहीं बता|सोचा नहीं|फाइनल नहीं|निर्णय नहीं|not sure|dont know|havent decided|not decided|rather not|prefer not|undecided|skip|pata (?:nahi|nhi)|decide nahi|share nahi|nahi batana|baad mein bata/;
const topicsByField = {
  budget: /बजट|budget/,
  area: /इलाका|जगह|लोकेशन|location|area/,
  beds: /बीएचके|कमरे|bhk|bedroom/,
  timeline: /कब तक|timeline|कब खरीद|कब लेना|when to buy/,
  finance: /लोन|loan|finance/,
  purpose: /निवेश|investment|purpose/,
};
function deferred(q: string, pending?: string) {
  if (!uncertain.test(q)) return;
  const clause = q.split(/[,।;!?]|लेकिन|\bbut\b/).find((s) => uncertain.test(s)) ?? q;
  return Object.entries(topicsByField).find(([, pattern]) => pattern.test(clause))?.[0] ?? pending;
}

function capture(q: string, session: Session) {
  const p = { ...session.profile };
  const value = budget(q);
  if (
    value &&
    (!/price|\brate\b|कीमत|discount|offer|quote|दाम/.test(q) ||
      /budget|बजट/.test(q))
  )
    p.budget = value;
  const numeric = numbers(q);
  if (!/compar|\bvs\b|तुलना/.test(q)) {
    const bhk = [
      ...numeric.matchAll(
        /(?<!\d)([1-9])\s*(?:b\s*h\s*k|bedrooms?|बी\s*एच\s*के|बेडरूम)/g,
      ),
    ];
    const accepted = bhk.filter((m) => !rejected(numeric, m));
    if (accepted.length === 1) p.beds = +accepted[0][1];
    else if (bhk.some((m) => +m[1] === p.beds)) delete p.beds;
    else if (session.prompt === "beds" && /^[1-9]$/.test(numeric))
      p.beds = +numeric;
  }
  const goals = [
    ...q.matchAll(
      /(?:self|family)$|self[- ]?use|खुद(?: रहने)?|रहने|(?:khud )?(?:rehne|rahne)(?: ke liye)?|own use|for myself|to live in|family ke liye|invest(?:ment)?|निवेश/g,
    ),
  ];
  for (const goal of goals) {
    if (uncertain.test(q) && /निवेश या|रहने या|investment or|or investment/.test(q)) continue;
    const kind = /invest|निवेश/.test(goal[0]) ? "Investment" : "Self-use";
    if (rejected(q, goal)) {
      if (p.purpose === kind) delete p.purpose;
    } else p.purpose = kind;
  }

  if (
    /own money|cash$|अपने पैसे|self[- ]?fund|own fund|cash purchase|बिना लोन|लोन नहीं|loan nahi|अपने फंड/.test(
      q,
    )
  )
    p.finance = "Self-funded";
  else if (
    /loan (chahiye|lunga|lungi|lena|lenge|required)|लोन (ले|लूँग|लूंग|चाहिए)|home loan|^loan$|^लोन$/.test(
      q,
    )
  )
    p.finance = "Loan";
  const period = numbers(q).match(
    /(\d+)\s*(months?|mahin[ae]y?|महीन[ेाों]*|years?|saal|साल)/,
  );
  if (period && !/possession|handover|delay|डिलीवरी|पज़ेशन/.test(q))
    p.timeline = period[1] + (/year|saal|साल/.test(period[2]) ? " yr" : " mo");
  else if (
    /jaldi nahi|जल्दी नहीं|no hurry|explor|(?:सिर्फ़?|बस) देख रह[ाी]|just looking|sirf dekh|बाद में खरीद|baad mein lenge/.test(
      q,
    )
  )
    p.timeline = "Exploring";
  else if (/immediate|तुरंत|turant|asap/.test(q)) p.timeline = "Now";
  locations(q, p, session.prompt === "commute");
  return p;
}

export function shortlist(p: Profile, projects: Project[]) {
  return projects.filter(
    (x) =>
      x.area !== p.excluded &&
      (!p.area || p.area === "Undecided" || x.area === p.area) &&
      layouts(x, p.beds).length > 0,
  );
}
const privacy =
  /\b(?:otp|aadhaar|aadhar|pan card|password|cvv|pin code)\b|ओटीपी|आधार|पासवर्ड|@|(?:\d[\s().+-]*){8,}|[a-z]{5}\d{4}[a-z]/i;
export function buyerDisplay(value: string) {
  return privacy.test(normalize(value)) ? "[Private details omitted]" : value.trim();
}
const stop =
  /बात मत|call na (?:kar|kr)|dobara (?:call|phone) (?:na|mt)|(?:call|msg|phone|message|contact) (?:mt|na) (?:karo|karna|krna|kro)|do not reach|stop contacting|\bstop\b|\bdnd\b|unsubscribe|remove (?:me|my)|never (?:call|contact|message)|(?:call|phone|message|contact|whatsapp|संपर्क|कॉल|फोन|फ़ोन|मैसेज).{0,15}(?:mat\b|मत|नहीं|न करें|nahi|nhi|band karo)|(?:dont|do not|no more|no|mat|मत)\s+(?:ever )?(?:call|phone|contact|message|text|whatsapp|कॉल|फोन|मैसेज)|दोबारा नहीं|परेशान मत|नंबर हटा|संपर्क बंद/;
const distance =
  /दूर|सफ़र|सफर|traffic|commute|\bdoor\b|\bduur\b|\bfar\b|पसंद नहीं|pasand nahi|ट्रैफिक/;
const expensive =
  /ज्यादा कीमत|ज़्यादा कीमत|महंग|महँग|महँगा|meh[ae]?ng|mah[ae]?ng|expensive|costly|over budget|budget se (?:upar|bahar)|बजट से (?:बाहर|ऊपर)|afford/;
const timing =
  /अभी जल्दी नहीं|जल्दी नहीं|no hurry|बाद में खरीद|सोच कर|soch ke|soch kar|jaldi nahi|baad mein lenge|later purchase|just looking/;
const yes =
  /^(?:haan+|ha+n?|ji|jee|yes|ok(?:ay)?|sure|bilkul|bolo|boliye|हाँ|हां|जी|बोलिए|बिल्कुल|ठीक है)(?=$|[ ,.!।])/;

// Resolve explicit refusals before looking for mentions of an action.
const contactBan =
  /(?:take|strike|drop) (?:me|my (?:number|name|details)) (?:off|from) (?:your |the |this )?(?:(?:sales|mailing|calling|contact|marketing|distribution) )?list|(?:calling|contact|mailing|marketing) list.{0,25}(?:remove|delete)|(?:नंबर|नम्बर|नाम).{0,30}(?:हटा|निकाल|मिटा|डिलीट)|(?:कॉल|फोन|फ़ोन|संपर्क|सम्पर्क|मैसेज|संदेश|मेसेज|व्हाट्सऐप)(?:\s+(?:बिल्कुल|बिलकुल|भी|मुझे|दोबारा|फिर|कीजिएगा|करना|करें|कभी|से|पर|अब|आप|कीजिए)){0,6}\s+(?:नहीं|मत|ना(?:\s|$)|न\s|बंद)|(?:दोबारा|फिर कभी|आगे से).{0,30}(?:ना|मत|न\s).{0,10}(?:कॉल|फोन|फ़ोन|संपर्क)|(?:never|no more|do not|dont|no)\s+(?:ever |again )?(?:calls?|calling|phone|contact|messages?|text|reach out|whatsapp)\b|(?:call|phone|message|contact|whatsapp)\s+(?:mujhe |dobara |bilkul )?(?:mat\b|mt\b|na\b|nahi|nhi)|\bdnd\b|unsubscribe|remove (?:me|my)|नंबर हटा|परेशान मत|संपर्क बंद|do not disturb/;
const visitWords = /\b(?:visits?|tour|appointment)\b|विज़?िट|साइट देख/;
const actionWords =
  /\b(?:call ?back|brochures?|details?|advisor|agent|manager|executive|whatsapp|appointment|visits?|tour)\b|कॉलबैक|कॉल बैक|सलाहकार|मैनेजर|मैसेज|विज़?िट|ब्रोशर|जानकारी भेज|साइट देख/;
function refusal(q: string, pendingVisit: boolean) {
  if (/^एक मिनट रुकिए[।!. ]*$/.test(q)) return;
  if (
    /(?:do not|dont|never|no longer) (?:want|wish|need) (?:to be )?(?:any )?(?:more )?(?:calls?\b(?! back)|contact|messages?|texts?|to hear from|phone calls?)|(?:please )?leave me alone|delete my (?:number|contact)|(?:संपर्क|कॉल|फोन|फ़ोन) (?:बिलकुल )?(?:ना|न) (?:कीजिये|कीजिए|कर)/.test(
      q,
    )
  )
    return "Do not contact";
  if (
    contactBan.test(q) ||
    /\bstop\b(?! (?:here|for now|this conversation))|^stop$/.test(q)
  )
    return "Do not contact";
  if (
    /(?:^|[ ,])(?:बस करो|बस कीजिए|रुको|रुक जाइए|रुकिए|बात बंद करो|बात खत्म करो|कॉल काट दो|फोन काट दो|बस|stop here|stop for now|stop this conversation)[।!., ]*$/.test(
      q,
    )
  )
    return "Ended";
  for (const clause of q.split(/[,।;!?]|\bbut\b|लेकिन|परंतु/)) {
    if (!actionWords.test(clause) && !pendingVisit) continue;
    const choice = clause.replace(
      /no hurry|जल्दी नहीं|jaldi nahi|not sure|पता नहीं/g,
      "",
    );
    if (
      /(?:\bno\b|\bnot\b|\bdont\b|\bnever\b|\bdecline\b|\bcancel\b|\bnot required\b|\bnahi[n]?\b|\bnhi\b|\bmat\b|नहीं|मत |ना कर|न कर|रद्द|मना)/.test(
        choice,
      )
    ) {
      return visitWords.test(clause) ||
        (pendingVisit && !actionWords.test(clause))
        ? "Visit declined"
        : "Declined";
    }
  }
  if (stop.test(q)) return "Do not contact";
}
function visitClock(q: string) {
  const m =
    q.match(
      /(?:^|[\s,])([+-]?\d+)(?::(\d+))?\s*(am|pm|बजे|baje)(?![\p{L}\p{M}\d])/u,
    ) ?? q.match(/(?:^|[\s,])([+-]?\d+):(\d+)(?![:\d])/);
  if (!m) return;
  const [, hh, mm, period] = m;
  const twelve = period === "am" || period === "pm";
  if (
    !/^\d{1,2}$/.test(hh) ||
    +hh > (twelve ? 12 : 23) ||
    (twelve && +hh === 0) ||
    (mm != null && !/^[0-5]\d$/.test(mm))
  )
    return null;
  return m[0].trim();
}

export function converse(
  prev: Session,
  input: string,
  mode: Locale | "auto",
  catalog: Project[],
  buyerWpm?: number,
): Exchange {
  const q = normalize(input)
    .replace(/(?:थ्री|three) *(?:बी *एच *के|bhk)/gu, "3 bhk")
    .replace(/(?:टू|two) *(?:बी *एच *के|bhk)/gu, "2 bhk")
    .replace(/(?:फोर|four) *(?:बी *एच *के|bhk)/gu, "4 bhk")
    .replace(/वेवसिटी|वेब सिटी/g, "वेव सिटी")
    .replace(/सिद्धार्थविहार/g, "सिद्धार्थ विहार")
    .replace(/^(?:हेलो|हैलो|hello)[,।! ]+(?=[^ ,।!])/i, "");
  if (!catalog.length || prev.closed || !q || input.length > 360)
    throw Error("Inactive or invalid practice turn");
  const masked = privacy.test(q);
  const prior = prev.style ?? defaults(mode === "auto" ? "hi" : mode);
  const style = masked ? { ...prior } : adapt(prior, q, mode === "auto", buyerWpm);
  if (mode !== "auto") style.language = mode;
  const state: Session = { ...prev, style, profile: { ...prev.profile } };
  const lang = style.language;
  const say = (hi: string, mix: string, en: string) =>
    lang === "hi" ? hi : lang === "mix" ? mix : en;
  const prompts = questions(style);
  const promptFor = (key: string) => say(...prompts[key]);
  const buyer = buyerDisplay(input);
  const finish = (reply: string, next: string, prompt?: string): Exchange => {
    state.prompt = prompt;
    state.next = next;
    if (!state.closed && !masked) {
      if (style.calm && state.confirmed) {
        reply = say("माफ़ कीजिए। ", "Maaf kijiye. ", "I’m sorry. ") + reply;
      }
      reply = address(style, reply);
    }
    return { state, buyer, reply };
  };
  const close = (reason: string, reply: string) => {
    if (reason !== "Visit interest only") {
      delete state.visitTime;
      delete state.visitDay;
      delete state.profile.when;
    }
    state.closed = reason;
    return finish(reply, reason);
  };
  // Contact refusals always win, including ambiguous English "do not call me" requests.
  const intent = q.replace(/(?:सर|मैम|मैडम) मत (?:कहिए|बोलिए|बुलाइए)|(?:sir|maam|madam) mat (?:boliye|bolo|kahiye)/g, " ");
  const facts = intent.replace(/पता नहीं|लोकेशन (?:अभी )?तय नहीं|location (?:not decided|undecided)/g, " ");
  const result = resolve(catalog, prev.selected, facts, prev.profile.beds);
  const declined = refusal(intent, prev.prompt === "visit" && !uncertain.test(q));
  if (
    declined === "Visit declined" ||
    declined === "Declined" ||
    declined === "Ended"
  ) {
    return close(
      declined,
      declined === "Ended"
        ? say(
          "जी, अभी यहीं रुकती हूँ।",
          "Ji, abhi yahin rukti hoon.",
          "Of course. I’ll stop here.",
        )
        : say(
          "ठीक है, कोई कार्रवाई नहीं होगी।",
          "Theek hai, koi action nahi hoga.",
          "Understood. No action will be taken.",
        ),
    );
  }
  if (
    declined === "Do not contact" ||
    ("exit" in result && result.exit === "do_not_call")
  )
    return close(
      "Do not contact",
      say(
        "जी, यहीं रुकती हूँ। आगे कोई संपर्क नहीं।",
        "Ji, yahin rukti hoon. Aage koi contact nahi.",
        "I’ll stop here. No further contact.",
      ),
    );
  if (
    /wrong (?:person|number)|galat (?:number|no)|गलत नंबर|गलत नम्बर|wrong no\b/.test(
      q,
    )
  )
    return close(
      "Wrong number",
      say(
        "माफ़ कीजिए, गलत नंबर है। यहीं रुकती हूँ।",
        "Maaf kijiye, galat number hai. Yahin rukti hoon.",
        "Sorry, I have the wrong number. I’ll stop here.",
      ),
    );
  if (
    /not interested|नहीं खरीदन[ीा]|खरीदना नहीं चाहत[ीा]|खरीदने में दिलचस्पी नहीं|interest (?:nahi|nhi)|दिलचस्पी नहीं|रुचि नहीं|nahi kharidna|mujhe nahi chahiye|not looking|no interest|मुझे नहीं चाहिए|^no(?: thanks)?[.! ]*$|^नहीं[। ]*$|^nahi[.! ]*$/.test(
      q,
    )
  )
    return close(
      "Declined",
      say(
        "ठीक है, आपके समय के लिए धन्यवाद।",
        "Theek hai, aapke samay ke liye shukriya.",
        "Thank you for your time.",
      ),
    );
  if (
    /(?:enquiry|inquiry|पूछताछ) नहीं|enquiry nahi|नहीं पूछा|याद नहीं|मैंने कोई पूछताछ नहीं|yaad nahi|didnt enquire|never enquired|पूछताछ नहीं|नहीं की थी/.test(
      q,
    )
  )
    return close(
      "Enquiry unconfirmed",
      say(
        "माफ़ कीजिए, पूछताछ की पुष्टि नहीं हुई। यहीं रुकते हैं।",
        "Maaf kijiye, enquiry confirm nahi hui. Yahin rukte hain.",
        "Sorry, I couldn’t confirm the enquiry. I’ll stop here.",
      ),
    );
  const callback =
    /call ?back|कॉलबैक|कॉल बैक|call later|बाद में (?:फोन|कॉल)|baad (?:me|mein) call|कल (?:फोन|कॉल)|kal call/.test(
      q,
    );
  if (
    callback ||
    /busy|व्यस्त|अभी समय नहीं|अभी वक्त नहीं|अभी बोल नहीं|बात नहीं कर सक|baat nahi kar sak|abhi time nhi|no time to talk|time nahi|abhi nahi(?! bata)|अभी बात नहीं|बात नहीं कर|abhi baat nahi|cant talk|cannot talk|बाद में बात|meeting|driving/.test(
      q,
    )
  )
    return close(
      callback ? "Callback requested" : "Busy",
      callback
        ? say(
          "ठीक है, बाद में बात करने का अनुरोध समझ गई। अभ्यास में कोई कॉल तय नहीं हुई।",
          "Baad mein baat karne ki request samajh gayi. Koi call schedule nahi hui.",
          "I understand you’d prefer a later call. No call has been scheduled.",
        )
        : say(
          "ठीक है, अभी यहीं रुकती हूँ।",
          "Theek hai, abhi yahin rukti hoon.",
          "Of course. I’ll let you go.",
        ),
    );
  if (masked)
    return finish(
      say(
        "कृपया निजी विवरण साझा न करें। केवल काल्पनिक ज़रूरत लिखें।",
        "Private details share na karein. Sirf imaginary requirement likhein.",
        "Please leave out personal details. Use a fictional example here.",
      ),
      prev.next,
      prev.prompt,
    );
  if (
    /are you (?:a )?(?:human|bot|ai)|आप इंसान|bot ho|ai ho|कौन बोल|kaun bol/.test(
      q,
    )
  )
    return finish(
      say(
        "मैं सिया हूँ, इस अभ्यास की वर्चुअल सेल्स असिस्टेंट। कोई असली कॉल नहीं हो रही है।",
        "Main Siya hoon, is practice ki virtual Sales Assistant. Koi real call nahi ho rahi.",
        "I’m Siya, the virtual sales assistant for this simulation. This isn’t a real call.",
      ),
      prev.next,
      prev.prompt,
    );
  if (prev.confirmed && /^(?:एक सेकंड|एक मिनट रुकिए|सुनिए|सुनो|मेरी बात सुनिए|मुझे बोलने दीजिए|एक बात और|let me speak|wait a second|ek second|suniye)[।!. ]*$/.test(q))
    return finish(say("जी, आप बताइए।", "Ji, aap bataiye.", "Of course, go ahead."), prev.next, prev.prompt);
  if (style.calm && !prev.confirmed && !yes.test(q))
    return close("Ended", say("माफ़ कीजिए, यहीं रुकती हूँ।", "Maaf kijiye, yahin rukti hoon.", "I’m sorry. I’ll stop here."));
  const held = deferred(q, prev.prompt);
  const hesitant = /nahi|nhi|नही|\bno\b/.test(
    (held && !prev.confirmed ? q.replace(uncertain, "") : q).replace(/जल्दी नहीं|jaldi nahi|no hurry|loan nahi|लोन नहीं/g, ""),
  );
  if (!prev.confirmed && (!yes.test(q) || hesitant))
    return finish(
      say(
        "पहले पुष्टि कर लें। क्या पूछताछ आपने की थी और अभी बात हो सकती है?",
        "Pehle confirm kar lein. Kya enquiry aapne ki thi aur abhi baat ho sakti hai?",
        "Did you make the property enquiry, and is now a good time to talk?",
      ),
      "Confirm enquiry",
    );
  state.confirmed = true;
  const p = (state.profile = capture(q, prev));
  const deferredKeys = new Set([held]);
  for (const clause of q.split(/[,।;!?]|लेकिन|\bbut\b/)) {
    if (!uncertain.test(clause)) continue;
    for (const [key, topic] of Object.entries(topicsByField))
      if (topic.test(clause)) deferredKeys.add(key);
  }
  for (const key of deferredKeys) {
    if (!key || !Object.hasOwn(topicsByField, key) || p[key as keyof Profile]) continue;
    state.skipped = [...new Set([...(state.skipped ?? []), key])];
    if (key === "budget") p.budget = "Undecided";
  }
  state.skipped = state.skipped?.filter((key) => !p[key as keyof Profile] || p[key as keyof Profile] === "Undecided");
  const ask = (key: string, lead = "", next = "Continue practice") =>
    finish(
      (lead + " " + promptFor(key)).trim(),
      next,
      key,
    );
  const follow = (lead = "") => {
    const key = (
      ["purpose", "area", "beds", "budget", "timeline"] as const
    ).find((k) => !p[k] && !state.skipped?.includes(k) && !(k === "area" && state.selected.length));
    return ask(
      key ?? "next",
      lead,
      key ? "Clarify " + key : "Discuss next step",
    );
  };
  const options = shortlist(p, catalog);
  const suggest = () =>
    options.length
      ? say(
        "लेआउट के अनुसार विकल्प हैं ",
        "Layout ke hisaab se options hain ",
        "Matching layouts include ",
      ) +
        options.map((x) => {
          if (style.detail !== "detailed" || style.calm) return x.name;
          const sizes = layouts(x, p.beds).map(([beds, area]) =>
            beds + " BHK · " + area + say(" वर्ग फुट कारपेट", " sq ft carpet", " sq ft carpet"));
          return x.name + " (" + x.area + ", " + sizes.join(", ") + ")";
        }).join(", ") + say("।", ".", ".")
      : say(
          "इस पसंद का लेआउट नहीं मिला।",
          "Is preference ka layout nahi mila.",
          "I couldn’t find a matching layout.",
        );
  const handoff = () =>
    close(
      "Advisor requested",
      say(
        "इस बात के लिए सेल्स सलाहकार से चर्चा उचित होगी। अभ्यास में किसी को अनुरोध नहीं भेजा गया है।",
        "Sales advisor se discussion sahi rahega. Practice mein kisi ko request nahi bheji gayi.",
        "A sales advisor could help with this. No request has been sent.",
      ),
    );
  if (
    /human|manager se|executive se|advisor se|sales (?:executive|advisor)|agent se|insaan|इंसान|मैनेजर से|एग्जीक्यूटिव|सलाहकार से|टीम से बात|talk to (?:an? )?(?:agent|manager|advisor)/.test(
      q,
    ) ||
    (prev.prompt === "advisor" && yes.test(q))
  )
    return handoff();
  if (
    /legal|title deed|registry|litigation|कानूनी|रजिस्ट्री|विवाद|court case|refund|रिफंड|agreement/.test(
      q,
    )
  )
    return finish(
      say(
        "दस्तावेज़ की जाँच के बिना पुष्टि नहीं कर सकती। क्या सलाहकार से बात करनी है?",
        "Documents check kiye bina confirm nahi kar sakti. Kya advisor se baat karni hai?",
        "I can’t confirm that without reviewing the documents. Would you like to speak with an advisor?",
      ),
      "Review documents",
      "advisor",
    );
  if (
    /whatsapp|brochure|details (?:only|bhej|send)|send details|डिटेल|ब्रोशर|जानकारी भेज|व्हाट्सऐप/.test(
      q,
    )
  )
    return close(
      "Details requested",
      say(
        "जानकारी की रुचि समझ गई। अभ्यास में कोई मैसेज नहीं भेजा गया।",
        "Details ki request samajh gayi. Practice mein koi message nahi bheja gaya.",
        "I understand you’d like more information. No message was sent.",
      ),
    );
  if ("exit" in result)
    return close(
      "Ended",
      say(
        "ठीक है, यहीं रुकती हूँ।",
        "Theek hai, yahin rukti hoon.",
        "I’ll stop here.",
      ),
    );
  const unrelated =
    /\b(?:ska|sg)[ -]+[\p{L}\p{M}]+/u.test(q) && !result.projects.length;
  if (unrelated) state.selected = [];
  if (result.projects.length) state.selected = result.projects;
  if (p.beds !== prev.profile.beds)
    state.selected = state.selected.filter(
      (x) =>
        layouts(x, p.beds).length > 0 || x.aliases.some((a) => q.includes(a)),
    );
  if (p.excluded)
    state.selected = state.selected.filter((x) => x.area !== p.excluded);
  if (p.area !== prev.profile.area && p.area)
    state.selected = state.selected.filter((x) => x.area === p.area);
  const answer = (topic: Turn["topic"]) =>
    respond({ topic, projects: state.selected, beds: p.beds }, lang);
  if (
    result.topic === "visit" ||
    /site (?:par|pe)|साइट पर|site visit|साइट विज़िट/.test(q) ||
    (prev.prompt === "visit" &&
      !/price|कीमत|महंग|mehng|cancel|दूर|budget|बजट|rera|रेरा/.test(q))
  ) {
    if (held === "visit")
      return close("Visit deferred", say("जी, जब सुविधाजनक हो तब तय कर लीजिए।", "Ji, jab convenient ho tab decide kar lijiye.", "Of course. Take your time."));
    const day = q.match(
      /sunday|monday|tuesday|wednesday|thursday|friday|saturday|रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|tomorrow|कल|\bkal\b|weekend|वीकेंड/,
    );
    const hour = visitClock(numbers(q));
    const date = day?.[0] ?? prev.visitDay;
    if (hour === null) {
      state.visitDay = date;
      delete state.visitTime;
      delete p.when;
      if (date) p.when = date;
      return finish(
        say(
          "समय स्पष्ट नहीं है। कृपया 7 pm या 19:00 जैसे सही समय की पुष्टि करें।",
          "Time clear nahi hai. 7 pm ya 19:00 jaise valid time ki pushti karein.",
          "Could you give a valid time such as 7 pm or 19:00?",
        ),
        "Clarify visit time",
        "visit",
      );
    }
    const period = q.match(/सुबह|शाम|दोपहर|रात|morning|evening|afternoon|subah|shaam/)?.[0];
    const time = hour && period && !/(am|pm)$/.test(hour)
      ? period + " " + hour
      : hour ?? prev.visitTime;
    state.visitDay = date;
    state.visitTime = time;
    if (date || time) p.when = [date, time].filter(Boolean).join(" ");
    if (!date || !time) {
      if (date)
        return finish(
          promptFor("hour"),
          "Visit interest",
          "visit",
        );
      if (time)
        return finish(
          say(
            "कौन सा दिन ठीक रहेगा?",
            "Kaunsa din theek rahega?",
            "Which day suits you?",
          ),
          "Visit interest",
          "visit",
        );
      return ask("visit", "", "Visit interest");
    }
    return close(
      "Visit interest only",
      say(
        "जी, आपकी पसंद " + date + " " + time + " है।",
        "Ji, aapki preference " + date + " " + time + " hai.",
        "Your preferred time is " + date + " " + time + ".",
      ),
    );
  }
  if (style.calm && !/price|कीमत|stock|cost|rera|availability|payment|emi|महंग|mehng|बजट|expensive/.test(q))
    return finish(say("हम यहीं रुक सकते हैं।", "Hum yahin ruk sakte hain.", "We can stop here."), prev.next, prev.prompt);
  if (expensive.test(q)) {
    p.concern = "Price";
    if (p.budget === "Undecided")
      return follow(
        say(
          "कोई बात नहीं, पहले लेआउट देखते हैं।",
          "Koi baat nahi, pehle layouts dekhte hain.",
          "That’s fine. We can start with layouts.",
        ),
      );
    if (!p.budget)
      return ask(
        "budget",
        say(
          "जी,",
          "Ji,",
          "Understood.",
        ),
        "Clarify budget",
      );
    return follow(
      say("जी, आपका बजट ", "Ji, aapka budget ", "Your budget is ") +
        p.budget + say(" है।", " hai.", "."),
    );
  }
  if (distance.test(q)) {
    p.concern = "Commute";
    if (!p.commute)
      return ask(
        "commute",
        say(
          "रोज़ की दूरी मायने रखती है।",
          "Daily commute important hai.",
          "Your daily commute matters.",
        ),
      );
  }
  if ((prev.prompt === "commute" || distance.test(q)) && p.commute)
    return follow(
      p.commute +
        say(
          " के लिए व्यस्त समय में रास्ता जाँचें। ",
          " ke liye peak hours mein route check karein. ",
          " is worth checking at peak hours. ",
        ),
    );
  if (
    /family se|wife se|husband se|परिवार से|घर पर पूछ|परिवार की|discuss with|spouse/.test(
      q,
    )
  ) {
    p.concern = "Family decision";
    return finish(
      say(
        "ज़रूर, परिवार के साथ आराम से तय करें। क्या तुलना के लिए कारपेट एरिया और लोकेशन देखें?",
        "Bilkul, family ke saath decide karein. Comparison ke liye carpet area aur location dekhein?",
        "Take your time to discuss it with your family. Shall we compare carpet area and location?",
      ),
      "Family review",
      "compare",
    );
  }
  if (
    /दूसरे ब्रोकर|दूसरा डीलर|another broker|dusra broker|other dealer|सस्ता दे|cheaper/.test(
      q,
    )
  ) {
    p.concern = "Other quote";
    return follow(
      say(
        "दोनों लिखित ऑफर में एक ही यूनिट, कारपेट एरिया, पार्किंग और कुल खर्च मिलाएँ।",
        "Dono written offers mein same unit, carpet area, parking aur total cost compare karein.",
        "Compare the same unit, carpet area, parking and total cost in both written offers.",
      ),
    );
  }
  if (/delay|भरोसा|trust|reliable|late hua|देरी|धोखा/.test(q)) {
    p.concern = "Builder confidence";
    return finish(
      say(
        "डेवलपर का रिकॉर्ड और RERA अपडेट जाँचें। हैंडओवर की गारंटी नहीं दे सकती।",
        "Developer record aur RERA updates check karein. Handover guarantee nahi de sakti.",
        "Check the developer’s record and RERA updates. I can’t guarantee handover.",
      ) +
        (state.selected.length
          ? " " + answer("completion")
          : say(
            " किस प्रोजेक्ट की बात है?",
            " Kaunsa project?",
            " Which project are you considering?",
          )),
      "Verify construction",
      "completion",
    );
  }
  if (timing.test(q)) {
    p.concern = "No rush";
    return follow(
      say(
        "बिल्कुल, अभी फैसला ज़रूरी नहीं है।",
        "Bilkul, abhi decision lena zaroori nahi hai.",
        "There’s no rush to decide.",
      ),
    );
  }
  if (
    /\bemi\b|ईएमआई|loan reject|loan approval|लोन मिलेगा|किस्त|ब्याज|interest rate/.test(
      q,
    )
  ) {
    p.concern = "Finance";
    return finish(
      say(
        "किस्त और लोन की मंज़ूरी बैंक की लिखित शर्तों पर निर्भर है। क्या सलाहकार से बात करनी है?",
        "EMI aur loan approval bank ki written terms par depend karte hain. Advisor se baat karni hai?",
        "Loan approval and instalments depend on the bank’s written terms. Would you like to speak with an advisor?",
      ),
      "Review finance",
      "advisor",
    );
  }
  if (result.topic === "returns")
    return finish(
      respond({ topic: "returns", projects: catalog }, lang),
      "Verify returns",
    );
  if (
    /स्टॉक|price|daam|keemat|kimat|discount|डिस्काउंट|\brate\b|cost|stock|availab|inventory|offer|कीमत|दाम|(?<![\p{L}\p{M}])रेट(?![\p{L}\p{M}])|खाली|उपलब्ध|छूट|kitne ka|कितने का/u.test(
      q,
    )
  ) {
    // Answer only the commercial fact the buyer actually asked for.
    const stock = /stock|availab|inventory|खाली|उपलब्ध|स्टॉक/.test(q);
    const price = /price|\brate\b|daam|keemat|kimat|cost|discount|offer|दाम|(?<![\p{L}\p{M}])रेट(?![\p{L}\p{M}])|कीमत|छूट|डिस्काउंट/u.test(q);
    const subject = stock && price
      ? say("कीमत और उपलब्धता", "Price aur availability", "Price and availability")
      : stock ? say("उपलब्धता", "Availability", "Availability")
      : /discount|छूट|डिस्काउंट/.test(q) ? say("छूट", "Discount", "Discount")
      : say("कीमत", "Price", "Price");
    return finish(
      subject + say(" की पुष्टि बाकी है।", " abhi unconfirmed hai.", stock && price ? " are unconfirmed." : " is unconfirmed."),
      "Verify price and stock",
      prev.prompt && !p[prev.prompt as keyof Profile] ? prev.prompt : undefined,
    );
  }
  if (/payment|पेमेंट|भुगतान|booking amount|down ?payment/.test(q))
    return finish(
      respond({ topic: "payment", projects: catalog }, lang),
      "Verify payment terms",
    );
  if (
    /compar|तुलना|vs\b|फर्क|better|बेहतर/.test(q) ||
    (prev.prompt === "compare" && yes.test(q))
  ) {
    if (state.selected.length === 2 && result.projects.length === 2)
      return finish(answer("compare"), "Compare layouts");
    return finish(
      say(
        "कृपया तुलना के लिए दोनों प्रोजेक्ट के नाम साथ लिखें।",
        "Comparison ke liye dono project names saath likhein.",
        "Please name the two projects you’d like to compare.",
      ),
      "Choose two projects",
    );
  }
  if (unrelated)
    return finish(
      say(
        "यह प्रोजेक्ट मेरी सूची में सत्यापित नहीं है।",
        "Ye project meri list mein verified nahi hai.",
        "I can’t verify that project from my list.",
      ),
      "Check project",
    );
  if (
    /suggest|recommend|shortlist|options|विकल्प|सुझा|कौन से प्रोजेक्ट|kaun se project/.test(
      q,
    )
  ) {
    if (!p.area && !p.beds) return state.skipped?.includes("area") ? follow() : ask("area");
    return finish(suggest(), "Review layouts");
  }
  if (held && state.skipped?.includes(held))
    return follow(say("जी,", "Ji,", "Of course."));
  if (state.selected.length && result.projects.length) {
    if (
      ["rera", "location", "amenities", "completion", "plans"].includes(
        result.topic,
      )
    )
      return finish(answer(result.topic), "Review project");
    if (prev.prompt === "completion")
      return finish(answer("completion"), "Verify construction");
    if (
      prev.prompt === "rera" ||
      prev.prompt === "location" ||
      prev.prompt === "amenities"
    )
      return finish(answer(prev.prompt), "Review project");
    if (state.selected.some((x) => x.aliases.some((a) => q.includes(a))))
      return finish(answer("plans"), "Review layouts");
  }
  if (
    ["rera", "location", "amenities", "completion"].includes(result.topic) ||
    /carpet|कारपेट|layout/.test(q)
  ) {
    return finish(
      say(
        "कृपया प्रोजेक्ट का नाम भी लिखें।",
        "Project ka naam bhi likhein.",
        "Which project do you mean?",
      ),
      "Choose a project",
      result.topic,
    );
  }
  const changed = JSON.stringify(prev.profile) !== JSON.stringify(p);
  if (!changed && prev.prompt === "next" && uncertain.test(q))
    return close("Ended", say("जी, आप आराम से सोच लीजिए।", "Ji, aap aaram se soch lijiye.", "Of course. Take your time."));
  if (prev.prompt === "next" && yes.test(q))
    return finish(
      say(
        "लेआउट या साइट विज़िट में से किस पर बात करें?",
        "Layout ya site visit, kis par baat karein?",
        "Shall we discuss layouts or a site visit?",
      ),
      "Discuss next step",
      "next",
    );
  if (
    prev.confirmed &&
    !changed &&
    yes.test(q) &&
    prev.prompt &&
    Object.hasOwn(prompts, prev.prompt)
  )
    return finish(
      say(
        "थोड़ा और बताइए।",
        "Thoda aur bataiye.",
        "Could you tell me a little more?",
      ) +
        " " +
        promptFor(prev.prompt),
      prev.next,
      prev.prompt,
    );
  if (!changed && prev.confirmed &&
    (style.form !== prior.form || style.title !== prior.title ||
     style.preferred !== prior.preferred || style.pace !== prior.pace ||
     style.detail !== prior.detail || style.language !== prior.language)) {
    if (style.detail === "detailed" && style.detail !== prior.detail && (p.area || p.beds))
      return finish(suggest(), "Review layouts");
    if (prev.prompt && Object.hasOwn(prompts, prev.prompt))
      return finish(promptFor(prev.prompt), prev.next, prev.prompt);
    return follow();
  }
  if (!changed && prev.confirmed && !yes.test(q))
    return finish(
      say(
        "यह बात समझ नहीं पाई। कृपया इसे दूसरे शब्दों में बताइए।",
        "Ye baat samajh nahi aayi. Doosre shabdon mein batayein, please.",
        "I didn’t quite follow. Could you rephrase that?",
      ),
      "Clarify request",
      prev.prompt,
    );
  // Keep layout suggestions in the preview unless the buyer asks for them.
  return follow(!prev.confirmed ? say("जी,", "Ji,", "Thanks.") : "");
}
