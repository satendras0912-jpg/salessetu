import {
  layouts,
  resolve,
  respond,
  type Project,
  type Turn,
} from "./project-knowledge";
import type { Language } from "./simulation";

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
type Pair = [string, string];
const prompts: Record<string, Pair> = {
  purpose: [
    "घर अपने रहने के लिए देख रहे हैं या निवेश के लिए?",
    "Ghar khud rehne ke liye chahiye ya investment ke liye?",
  ],
  area: [
    "वेव सिटी, सिद्धार्थ विहार या कोई और इलाका पसंद है?",
    "Wave City, Siddharth Vihar ya koi aur area pasand hai?",
  ],
  beds: ["कितने BHK का घर चाहिए?", "Kitne BHK ka ghar chahiye?"],
  budget: [
    "सभी खर्च मिलाकर कितना बजट रखना चाहेंगे?",
    "Sab kharche mila kar kitna budget rakhna chahenge?",
  ],
  timeline: ["खरीदने का विचार कब तक है?", "Kab tak khareedne ka plan hai?"],
  finance: [
    "लोन लेने का विचार है या अपने फंड से खरीदेंगे?",
    "Loan ka plan hai ya self-funded purchase hai?",
  ],
  next: [
    "पहले लेआउट देखें या साइट विज़िट पर बात करें?",
    "Pehle layout dekhein ya site visit par baat karein?",
  ],
  commute: [
    "रोज़ किस इलाके तक आना-जाना होगा?",
    "Roz kis area tak aana-jaana hoga?",
  ],
  visit: [
    "विज़िट के लिए कौन सा दिन और समय पसंद है? अभी बुकिंग नहीं हुई है।",
    "Visit ke liye kaunsa din aur time pasand hai? Abhi booking nahi hui hai.",
  ],
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[’']/g, "")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/\s+/g, " ")
    .trim();
const units = "crores?|cr|karod|करोड़|करोड|lakhs?|lacs?|लाख";
function budget(q: string) {
  if (
    /(?:emi|salary|किस्त|down ?payment|booking amount|income|rent|किराया|कमाई|आय|वेतन|लोन राशि|loan amount)/.test(
      q,
    )
  )
    return;
  const s = q
    .replace(/डेढ़|डेढ|dedh|derh/g, "1.5")
    .replace(/ढाई|dhai/g, "2.5")
    .replace(/सवा|sawa/g, "1.25")
    .replace(/(?:एक|\bek\b|\bone\b)(?=\s*(?:करो|cr|karod))/g, "1")
    .replace(/(?:दो|\bdo\b|\btwo\b)(?=\s*(?:करो|cr|karod))/g, "2");
  const range = s.match(
    new RegExp(
      "(\\d+(?:\\.\\d+)?)\\s*(" +
        units +
        ")?\\s*(?:to|से|se|[-–])\\s*(\\d+(?:\\.\\d+)?)\\s*(" +
        units +
        ")",
    ),
  );
  const money = (n: string, u: string) =>
    "₹" + Number(n) + (/^(?:cr|karod|करो)/.test(u) ? " Cr" : " lakh");
  if (range)
    return (
      money(range[1], range[2] || range[4]) + " – " + money(range[3], range[4])
    );
  const values = [
    ...s.matchAll(new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + units + ")", "g")),
  ];
  if (!values.length) return;
  if (
    values.length > 1 &&
    !/नहीं|nahi|instead|actually|अब|ab |revised/.test(s) &&
    !/(?:cr|crore|करोड़)\s*\d+\s*(?:lakh|लाख)/.test(s)
  )
    return;
  const last = values[values.length - 1];
  if (
    values.length === 2 &&
    !/नहीं|nahi|instead|actually|अब|ab |revised/.test(s) &&
    /Cr/.test(money(values[0][1], values[0][2])) &&
    /lakh/.test(money(last[1], last[2])) &&
    Number(last[1]) < 100
  )
    return money(
      String((Number(values[0][1]) * 100 + Number(last[1])) / 100),
      "cr",
    );
  return money(last[1], last[2]);
}
const areas: [RegExp, string][] = [
  [/\bwave(?: city)?\b|वेव(?: सिटी)?/, "Wave City"],
  [/sidd?harth? vihar|सिद्धार्थ विहार/, "Siddharth Vihar"],
  [/greater noida west|ग्रेटर नोएडा वेस्ट/, "Greater Noida West"],
  [/noida|नोएडा/, "Noida"],
  [/delhi|दिल्ली/, "Delhi"],
  [/gurugram|gurgaon|गुरुग्राम/, "Gurugram"],
];
function capture(q: string, session: Session) {
  const p = { ...session.profile };
  const value = budget(q);
  if (
    value &&
    (!/price|rate|कीमत|discount|offer|quote|दाम/.test(q) ||
      /budget|बजट/.test(q))
  )
    p.budget = value;
  const bhk = [
    ...q.matchAll(/([1-9])\s*(?:b\s*h\s*k|bedrooms?|बी\s*एच\s*के|बेडरूम)/g),
  ];
  if (bhk.length && !/compare|vs\b|तुलना/.test(q))
    p.beds = Number(bhk[bhk.length - 1][1]);
  else if (session.prompt === "beds" && /^[1-9]$/.test(q)) p.beds = Number(q);
  if (
    /(?:self|family)$|self[- ]?use|खुद|रहने|rehne|rahne|own use|family ke liye|निवेश नहीं|investment nahi/.test(
      q,
    )
  )
    p.purpose = "Self-use";
  else if (/invest|निवेश/.test(q)) p.purpose = "Investment";
  if (
    /own money|cash$|अपने पैसे|self[- ]?fund|own fund|cash purchase|बिना लोन|लोन नहीं|loan nahi|अपने फंड/.test(
      q,
    )
  )
    p.finance = "Self-funded";
  else if (
    /loan (chahiye|lunga|lena|lenge|required)|लोन (ले|चाहिए)|home loan|^loan$|^लोन$/.test(
      q,
    )
  )
    p.finance = "Loan";
  const period = q.match(
    /(\d+)\s*(months?|mahin[ae]y?|महीन[ेाों]*|years?|saal|साल)/,
  );
  if (period && !/possession|handover|delay|डिलीवरी|पज़ेशन/.test(q))
    p.timeline = period[1] + (/year|saal|साल/.test(period[2]) ? " yr" : " mo");
  else if (
    /jaldi nahi|जल्दी नहीं|no hurry|explor|देख रहा|just looking|sirf dekh|बाद में खरीद|baad mein lenge/.test(
      q,
    )
  )
    p.timeline = "Exploring";
  else if (/immediate|तुरंत|turant|asap/.test(q)) p.timeline = "Now";
  const matches = areas.filter(([pattern]) => pattern.test(q));
  if (
    matches.length === 1 &&
    !/compare|vs\b|तुलना|office|ऑफिस|काम पर|commute/.test(q) &&
    session.prompt !== "commute"
  ) {
    const area = matches[0][1];
    if (/door|दूर|\bfar\b|pasand nahi|पसंद नहीं|avoid|नहीं चाहिए/.test(q)) {
      p.excluded = area;
      if (p.area === area) delete p.area;
    } else if (!/location|address|कहाँ|kahan/.test(q)) {
      p.area = area;
      if (p.excluded === area) delete p.excluded;
    }
  }
  if (session.prompt === "commute" || /office|ऑफिस/.test(q)) {
    const work = matches[matches.length - 1]?.[1];
    if (work) p.commute = work;
  }
  const skip =
    /पता नहीं|not sure|decide nahi|बाद में बता|share nahi|skip|तय नहीं|undecided|बताना नहीं/.test(
      q,
    );
  if (
    skip &&
    session.prompt &&
    ["area", "purpose", "budget", "timeline", "finance"].includes(
      session.prompt,
    )
  )
    Object.assign(p, { [session.prompt]: "Undecided" });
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

export function converse(
  prev: Session,
  input: string,
  lang: Language,
  catalog: Project[],
): Exchange {
  const q = normalize(input);
  if (!catalog.length || prev.closed || !q || input.length > 360)
    throw Error("Inactive or invalid practice turn");
  const say = (a: string, b: string) => (lang === "hi" ? a : b);
  const state = { ...prev, profile: { ...prev.profile } };
  const masked = privacy.test(q);
  const buyer = masked ? "[Private details omitted]" : input.trim();
  const finish = (reply: string, next: string, prompt?: string): Exchange => {
    state.prompt = prompt;
    state.next = next;
    return { state, buyer, reply };
  };
  const close = (reason: string, reply: string) => {
    state.closed = reason;
    return finish(reply, reason);
  };
  const result = resolve(catalog, prev.selected, q, prev.profile.beds);
  if (stop.test(q) || ("exit" in result && result.exit === "do_not_call"))
    return close(
      "Do not contact",
      say(
        "जी, यहीं रुकती हूँ। आगे कोई संपर्क नहीं।",
        "Ji, yahin rukti hoon. Aage koi contact nahi.",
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
      ),
    );
  if (
    /not interested|interest (?:nahi|nhi)|दिलचस्पी नहीं|रुचि नहीं|नहीं खरीदना|nahi kharidna|mujhe nahi chahiye|not looking|no interest|मुझे नहीं चाहिए|^no(?: thanks)?[.! ]*$|^नहीं[। ]*$|^nahi[.! ]*$/.test(
      q,
    )
  )
    return close(
      "Declined",
      say(
        "ठीक है, आपके समय के लिए धन्यवाद।",
        "Theek hai, aapke samay ke liye shukriya.",
      ),
    );
  if (
    /enquiry nahi|नहीं पूछा|याद नहीं|मैंने कोई पूछताछ नहीं|yaad nahi|didnt enquire|never enquired|पूछताछ नहीं|नहीं की थी/.test(
      q,
    )
  )
    return close(
      "Enquiry unconfirmed",
      say(
        "माफ़ कीजिए, पूछताछ की पुष्टि नहीं हुई। यहीं रुकते हैं।",
        "Maaf kijiye, enquiry confirm nahi hui. Yahin rukte hain.",
      ),
    );
  const callback =
    /call ?back|call later|बाद में (?:फोन|कॉल)|baad (?:me|mein) call|कल (?:फोन|कॉल)|kal call/.test(
      q,
    );
  if (
    callback ||
    /busy|व्यस्त|अभी समय नहीं|time nahi|abhi nahi|अभी बात नहीं|बात नहीं कर|abhi baat nahi|cant talk|cannot talk|बाद में बात|meeting|driving/.test(
      q,
    )
  )
    return close(
      callback ? "Callback requested" : "Busy",
      callback
        ? say(
            "ठीक है, बाद में बात करने का अनुरोध समझ गई। अभ्यास में कोई कॉल तय नहीं हुई।",
            "Baad mein baat karne ki request samajh gayi. Koi call schedule nahi hui.",
          )
        : say(
            "ठीक है, अभी यहीं रुकती हूँ।",
            "Theek hai, abhi yahin rukti hoon.",
          ),
    );
  if (masked)
    return finish(
      say(
        "कृपया निजी विवरण साझा न करें। केवल काल्पनिक ज़रूरत लिखें।",
        "Private details share na karein. Sirf imaginary requirement likhein.",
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
      ),
      prev.next,
      prev.prompt,
    );
  const hesitant = /nahi|nhi|नही|\bno\b/.test(
    q.replace(/जल्दी नहीं|jaldi nahi|no hurry|loan nahi|लोन नहीं/g, ""),
  );
  if (!prev.confirmed && (!yes.test(q) || hesitant))
    return finish(
      say(
        "पहले पुष्टि कर लें। क्या पूछताछ आपने की थी और अभी बात कर सकते हैं?",
        "Pehle confirm kar lein. Kya enquiry aapne ki thi aur abhi baat kar sakte hain?",
      ),
      "Confirm enquiry",
    );
  state.confirmed = true;
  const p = (state.profile = capture(q, prev));
  const ask = (key: string, lead = "", next = "Continue practice") =>
    finish(
      (lead + " " + prompts[key][lang === "hi" ? 0 : 1]).trim(),
      next,
      key,
    );
  const follow = (lead = "") => {
    const key = (
      ["purpose", "area", "beds", "budget", "timeline", "finance"] as const
    ).find((k) => !p[k] && !(k === "area" && state.selected.length));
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
        ) +
        options.map((x) => x.name).join(", ") +
        say(
          "। कीमत और स्टॉक की पुष्टि बाकी है।",
          ". Price aur stock abhi unconfirmed hain.",
        )
      : say(
          "इन शर्तों के लिए मेरे पास सत्यापित लेआउट नहीं है। दूसरे विकल्प की जाँच टीम से करनी होगी।",
          "In requirements ka verified layout nahi hai. Team se alternatives check karne honge.",
        );
  const handoff = () =>
    close(
      "Advisor requested",
      say(
        "इस बात के लिए सेल्स सलाहकार से चर्चा उचित होगी। अभ्यास में किसी को अनुरोध नहीं भेजा गया है।",
        "Sales advisor se discussion sahi rahega. Practice mein kisi ko request nahi bheji gayi.",
      ),
    );
  if (
    /(?:advisor|manager|executive|सलाहकार|मैनेजर|visit|विज़िट|whatsapp|मैसेज|brochure|ब्रोशर).{0,20}(?:nahi|nhi|नहीं)|no (?:advisor|brochure|messages|visit)|cancel visit|विज़िट रद्द/.test(
      q,
    )
  )
    return close(
      prev.prompt === "visit" || /visit|विज़िट/.test(q)
        ? "Visit declined"
        : "Declined",
      say(
        "ठीक है, कोई कार्रवाई नहीं होगी।",
        "Theek hai, koi action nahi hoga.",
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
        "दस्तावेज़ की जाँच के बिना पुष्टि नहीं कर सकती। क्या आप सलाहकार से बात करना चाहेंगे?",
        "Documents check kiye bina confirm nahi kar sakti. Kya advisor se baat karna chahenge?",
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
      ),
    );
  if ("exit" in result)
    return close(
      "Ended",
      say("ठीक है, यहीं रुकती हूँ।", "Theek hai, yahin rukti hoon."),
    );
  const unrelated =
    /\b(?:ska|sg)[ -]+[\p{L}\p{M}]+/u.test(q) && !result.projects.length;
  if (unrelated) state.selected = [];
  if (result.projects.length) state.selected = result.projects;
  if (p.excluded)
    state.selected = state.selected.filter((x) => x.area !== p.excluded);
  if (p.area !== prev.profile.area && p.area)
    state.selected = state.selected.filter((x) => x.area === p.area);
  const answer = (topic: Turn["topic"]) =>
    respond({ topic, projects: state.selected, beds: p.beds }, lang);
  if (
    /(?:visit|विजिट|विज़िट|साइट देख).{0,12}(?:नहीं|nahi|cancel)|not now/.test(q)
  )
    return close(
      "Visit declined",
      say(
        "ठीक है, कोई विज़िट तय नहीं है।",
        "Theek hai, koi visit schedule nahi hai.",
      ),
    );
  if (
    result.topic === "visit" ||
    /site (?:par|pe)|साइट पर|site visit|साइट विज़िट/.test(q) ||
    (prev.prompt === "visit" &&
      !/price|कीमत|महंग|mehng|cancel|दूर|budget|बजट|rera|रेरा/.test(q))
  ) {
    const day = q.match(
      /sunday|monday|tuesday|wednesday|thursday|friday|saturday|रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|tomorrow|कल|\bkal\b|weekend|वीकेंड/,
    );
    const hour = q.match(
      /(?:^|\s)((?:[01]?\d|2[0-3])(?::[0-5]\d)?\s*(?:am|pm|बजे|baje))/,
    );
    const date = day?.[0] ?? prev.visitDay;
    const time = hour?.[1] ?? prev.visitTime;
    state.visitDay = date;
    state.visitTime = time;
    if (date || time) p.when = [date, time].filter(Boolean).join(" ");
    if (!date || !time) {
      if (date)
        return finish(
          say(
            "किस समय आना चाहेंगे? बुकिंग अभी बाकी है।",
            "Kaunsa time pasand hai? Booking abhi baaki hai.",
          ),
          "Visit interest",
          "visit",
        );
      if (time)
        return finish(
          say(
            "कौन सा दिन ठीक रहेगा? बुकिंग अभी बाकी है।",
            "Kaunsa din theek rahega? Booking abhi baaki hai.",
          ),
          "Visit interest",
          "visit",
        );
      return ask("visit", "", "Visit interest");
    }
    return close(
      "Visit interest only",
      say(
        "समय की पसंद समझ गई। टीम की पुष्टि बाकी है, कोई बुकिंग नहीं हुई है।",
        "Time preference samajh gayi. Team ki confirmation baaki hai, koi booking nahi hui.",
      ),
    );
  }
  if (expensive.test(q)) {
    p.concern = "Price";
    if (p.budget === "Undecided")
      return follow(
        say(
          "कोई बात नहीं, पहले लेआउट देखते हैं।",
          "Koi baat nahi, pehle layouts dekhte hain.",
        ),
      );
    if (!p.budget)
      return ask(
        "budget",
        say(
          "समझ गई। बेस प्राइस के अलावा पार्किंग और दूसरे खर्च भी मायने रखते हैं।",
          "Samajh gayi. Base price ke saath parking aur extra charges bhi matter karte hain.",
        ),
        "Clarify budget",
      );
    return follow(
      say("आपकी सीमा ", "Aapki limit ") +
        p.budget +
        say(
          " है। लिखित कुल खर्च के बिना बजट में होने का दावा नहीं करूँगी।",
          " hai. Written total cost ke bina budget fit confirm nahi karungi.",
        ),
    );
  }
  if (distance.test(q)) {
    p.concern = "Commute";
    if (!p.commute)
      return ask(
        "commute",
        say("रोज़ की दूरी मायने रखती है।", "Daily commute important hai."),
      );
  }
  if ((prev.prompt === "commute" || distance.test(q)) && p.commute)
    return follow(
      p.commute +
        say(
          " के लिए व्यस्त समय में रास्ता जाँचें। ",
          " ke liye peak hours mein route check karein. ",
        ) +
        (p.excluded || p.beds ? suggest() : ""),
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
      ),
    );
  }
  if (/delay|भरोसा|trust|reliable|late hua|देरी|धोखा/.test(q)) {
    p.concern = "Builder confidence";
    return finish(
      say(
        "डेवलपर का रिकॉर्ड और RERA अपडेट जाँचें। हैंडओवर की गारंटी नहीं दे सकती।",
        "Developer record aur RERA updates check karein. Handover guarantee nahi de sakti.",
      ) +
        (state.selected.length
          ? " " + answer("completion")
          : say(" किस प्रोजेक्ट की बात है?", " Kaunsa project?")),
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
        "किस्त और लोन की मंज़ूरी बैंक की लिखित शर्तों पर निर्भर है। क्या आप सलाहकार से बात करना चाहेंगे?",
        "EMI aur loan approval bank ki written terms par depend karte hain. Advisor se baat karna chahenge?",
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
    /price|daam|keemat|kimat|discount|डिस्काउंट|\brate\b|cost|stock|availab|inventory|offer|कीमत|दाम|रेट|खाली|उपलब्ध|छूट|kitne ka|कितने का/.test(
      q,
    )
  )
    return finish(
      respond({ topic: "price", projects: catalog }, lang),
      "Verify price and stock",
    );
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
      ),
      "Choose two projects",
    );
  }
  if (unrelated)
    return finish(
      say(
        "यह प्रोजेक्ट मेरी सूची में सत्यापित नहीं है।",
        "Ye project meri list mein verified nahi hai.",
      ),
      "Check project",
    );
  if (
    /suggest|recommend|shortlist|options|विकल्प|सुझा|कौन से प्रोजेक्ट|kaun se project/.test(
      q,
    )
  ) {
    if (!p.area && !p.beds) return ask("area");
    return finish(suggest(), "Review layouts");
  }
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
      say("कृपया प्रोजेक्ट का नाम भी लिखें।", "Project ka naam bhi likhein."),
      "Choose a project",
      result.topic,
    );
  }
  const changed = JSON.stringify(prev.profile) !== JSON.stringify(p);
  if (prev.prompt === "next" && yes.test(q))
    return finish(
      say(
        "लेआउट या साइट विज़िट में से किस पर बात करें?",
        "Layout ya site visit, kis par baat karein?",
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
      say("थोड़ा और बताइए।", "Thoda aur bataiye.") +
        " " +
        prompts[prev.prompt][lang === "hi" ? 0 : 1],
      prev.next,
      prev.prompt,
    );
  if (!changed && prev.confirmed && !yes.test(q))
    return finish(
      say(
        "यह बात समझ नहीं पाई। क्या आप इसे दूसरे शब्दों में बताएँगे?",
        "Ye baat samajh nahi aayi. Doosre shabdon mein bata sakte hain?",
      ),
      "Clarify request",
      prev.prompt,
    );
  return follow(
    p.beds &&
      p.area &&
      (!prev.profile.beds ||
        prev.profile.area !== p.area ||
        prev.profile.beds !== p.beds)
      ? suggest()
      : say("जी, समझ गई।", "Ji, samajh gayi."),
  );
}
