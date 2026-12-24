// Local grammar and delivery preferences only. Never infer identity from a name or voice.
export type Locale = "hi" | "mix" | "en";
type Form = "neutral" | "masculine" | "feminine";
export type Style = {
  language: Locale;
  preferred?: Locale;
  form: Form;
  title?: "sir" | "maam" | "ji";
  pace: "normal" | "slow" | "quick";
  detail: "standard" | "brief" | "detailed";
  calm: boolean;
};
export function defaults(language: Locale): Style {
  return { language, form: "neutral", pace: "normal", detail: "standard", calm: false };
}

function requestedLanguage(q: string): Locale | undefined {
  if (/^(?:please )?(?:speak |reply |switch to |in )?(?:english|अंग्रेज़?ी)(?: please| में.*| me.*| only)?[.!। ]*$|(?:speak|reply|talk|explain|switch to) (?:in )?english\b|english (?:mein|me|please)|अंग्रेज़?ी में/.test(q)) return "en";
  if (/hinglish (?:me|please)|\bin hinglish\b|हिंग्लिश में|^hinglish$/.test(q)) return "mix";
  if (/हिंदी में|हिन्दी में|\bin hindi\b|hindi (?:me|please)|^hindi$/.test(q)) return "hi";
}
function detect(q: string, fallback: Locale): Locale {
  if (/[अ-ह]/u.test(q)) return "hi";
  if (/\b(haan|han|ji|mujhe|kya|mein|main|hoon|chahiye|dekh|rahi|raha|hai|hain|batao|bataiye|karna|nahi|kaise|boliye|liye|kitna|apne|meri|mera|baje)\b/.test(q)) return "mix";
  if (/\b(i|im|my|we|could|would|please|call me|address me|can you|what|how|tell me|looking for|show me|for myself|interested in|want|need|the|is there|do you)\b/.test(q)) return "en";
  return fallback; // A project name, number or short acknowledgement is not a language change.
}

function grammar(q: string, last: Form): Form {
  if (/neutral|तटस्थ|लिंग का अनुमान|gender.free/.test(q)) return "neutral";
  const forms = new Set<Form>();
  // Restrict agreement to first-person singular, ignoring quoted and reported speech.
  if (/कह(?:ती|ता|ते)|कहा(?!ँ)|बोला|बोली|बताया|\b(said|says|kehti|kehta|bola|boli)\b/.test(q)) return last;
  const speech = q.replace(/"[^"]*"|“[^”]*”|‘[^’]*’/g, "");
  for (const part of speech.split(/[,।.!?;]|\b(?:but|lekin)\b|लेकिन/)) {
    if (/example|उदाहरण/.test(part)) continue;
    const first = /(?:^|\s)(?:मैं|main|mai)(?:\s|$)/.test(part);
    if (!first && /मेरी|मेरा|वो |वह |उनकी|पत्नी|पति|भाई|बहन|\b(meri|mera|woh|wife|husband|she|he|sister|brother)\b/.test(part)) continue;
    for (const m of part.matchAll(/(?:^|\s)(रही|चाहती|सकती|करती|लेती|रहा|चाहता|सकता|करता|लेता|rahi|rhi|chahti|chahati|sakti|karti|raha|rha|chahta|chahata|sakta|karta)\s+(?:हूँ|हूं|हू|hu|hun|hoon|hoom)(?=$|\s)/g)) {
      forms.add(/[ीi]$/.test(m[1]) ? "feminine" : "masculine");
    }
    if (first && /(?:^|\s)(?:महिला|लड़की|ladki|female) (?:हूँ|हूं|hu|hoon)/.test(part)) forms.add("feminine");
    if (first && /(?:^|\s)(?:पुरुष|लड़का|ladka|male) (?:हूँ|हूं|hu|hoon)/.test(part)) forms.add("masculine");
    if (/\bi(?: am|m) (?:a )?(?:woman|female)\b/.test(part)) forms.add("feminine");
    if (/\bi(?: am|m) (?:a )?(?:man|male)\b/.test(part)) forms.add("masculine");
  }
  return forms.size === 1 ? [...forms][0] : forms.size ? "neutral" : last;
}

export function adapt(previous: Style, q: string, automatic: boolean, buyerWpm?: number): Style {
  const s = { ...previous };
  const requested = requestedLanguage(q);
  if (automatic && requested) s.preferred = requested;
  if (automatic) s.language = s.preferred ?? detect(q, s.language);
  const before = s.form;
  s.form = grammar(q, s.form);
  if (before !== s.form && (before !== "neutral" ||
      (s.title === "sir" && s.form === "feminine") ||
      (s.title === "maam" && s.form === "masculine"))) delete s.title;
  if (/सिर्फ़? जी|केवल जी|बस जी|only ji|just ji|sirf ji|no title|neutral|(?:sir|maam|madam|सर|मैम|मैडम) (?:मत|नहीं|mat|nahi)|(?:dont|do not) (?:call|address) me (?:as )?(?:sir|maam|madam)/.test(q)) s.title = "ji";
  else if (/मुझे (?:मैम|मैडम) (?:कह|बोल|बुला)|(?:call me|address me as) (?:maam|madam)\b|mujhe (?:maam|madam) (?:bol|kah|bula)/.test(q)) s.title = "maam";
  else if (/मुझे सर (?:कह|बोल|बुला)|(?:call me|address me as) sir\b|mujhe sir (?:bol|kah|bula)/.test(q)) s.title = "sir";
  // Optional fictional speech timing from the simulator. Never time typing or record a mic.
  if (buyerWpm && buyerWpm >= 60 && buyerWpm <= 260)
    s.pace = buyerWpm < 115 ? "slow" : buyerWpm > 170 ? "quick" : "normal";
  if (/धीरे (?:बोल|बत)|धीमी गति|dheere (?:bol|bata)|dhire bol|speak slow|slow(?:er|ly| down)\b|^धीरे$|^slow$/.test(q)) s.pace = "slow";
  else if (/तेज़? बोल|जल्दी बत|jaldi bata|speak faster|quickly|तेज़?ी से/.test(q)) s.pace = "quick";
  else if (/normal speed|सामान्य गति|normal pace/.test(q)) s.pace = "normal";
  if (/संक्षेप|कम शब्द|कम समय|छोटा जवाब|short (?:answer|mein|me)|brief|quick summary|जल्दी बत|jaldi bata|थोड़ा समय|little time/.test(q)) s.detail = "brief";
  else if (/विस्तार|पूरी जानकारी|डिटेल में|detail mein|in detail|serious buyer|गंभीर खरीदार|ready to buy|खरीदने के लिए तैयार/.test(q)) s.detail = "detailed";
  s.calm = /गुस्स|नाराज़?|परेशान|तंग आ|बार.बार|angry|upset|irritated|frustrated|naraz|gussa|baar baar/.test(q);
  return s;
}

export function address(s: Style, text: string) {
  const title = s.title;
  if (!title) return text;
  if (title === "ji") {
    if (s.language === "en" || /^(जी|Ji)[ ,]|^माफ़|^Maaf/.test(text)) return text;
    return (s.language === "hi" ? "जी, " : "Ji, ") + text;
  }
  const salutation = s.language === "hi"
    ? (title === "sir" ? "सर" : "मैम")
    : (title === "sir" ? "Sir" : "Ma’am");
  return salutation + ", " + text.replace(/^(?:जी|Ji), /, "");
}

export function opening(lang: Locale, org: string) {
  if (lang === "hi") return "नमस्ते जी, मैं " + org.replace("Kavyarpit Realty Pvt Ltd", "काव्यार्पित रियल्टी प्राइवेट लिमिटेड") + " से सेल्स असिस्टेंट सिया बोल रही हूँ। क्या आपने प्रॉपर्टी इन्क्वायरी की थी? क्या अभी दो मिनट बात कर सकते हैं?";
  if (lang === "mix") return "Namaste ji, main " + org + " se Sales Assistant Siya bol rahi hoon. Kya aapne property enquiry ki thi? Kya abhi do minute baat kar sakte hain?";
  return "Hello, this is Siya, Sales Assistant at " + org + ". Did you enquire about a property? Is now a good time for a two-minute chat?";
}
