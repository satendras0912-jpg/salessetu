"use client";
import { useState } from "react";

const scenarios = [
  [
    "Send details",
    "Share the floor plan first",
    "Review the buyer’s WhatsApp permission. Send an approved follow-up once the channel is connected.",
    "Awaiting reply",
  ],
  [
    "Call later",
    "Call tomorrow after 4 pm",
    "Assign a callback to an advisor. Check calling preferences and confirm a suitable time in IST.",
    "Callback requested",
  ],
  [
    "Visit",
    "Can we see it on Saturday?",
    "Check availability with the project team. Confirm the time and guide with the buyer before booking.",
    "Visit requested",
  ],
];

const hindi = [
  [
    "जानकारी भेजें",
    "पहले फ़्लोर प्लान भेज दीजिए।",
    "खरीदार की WhatsApp अनुमति जाँचें। चैनल चालू होने के बाद स्वीकृत मैसेज भेजें।",
    "जवाब का इंतज़ार है",
  ],
  [
    "बाद में कॉल",
    "कल शाम चार बजे के बाद कॉल कीजिए।",
    "खरीदार की पसंद के अनुसार संबंधित सलाहकार के लिए कॉल का समय दर्ज करें।",
    "कॉल का अनुरोध मिला",
  ],
  [
    "साइट विज़िट",
    "क्या हम शनिवार को प्रॉपर्टी देख सकते हैं?",
    "प्रोजेक्ट टीम से समय जाँचें। बुकिंग से पहले खरीदार से समय और गाइड के नाम की पुष्टि करें।",
    "विज़िट का अनुरोध मिला",
  ],
];

export default function BuyerWalkthrough() {
  const [choice, setChoice] = useState(0);
  const [inHindi, setInHindi] = useState(false);
  const examples = inHindi ? hindi : scenarios;
  const [, quote, action, status] = examples[choice];
  return (
    <section
      lang={inHindi ? "hi" : "en"}
      aria-label={inHindi ? "उदाहरण" : "Interactive sample enquiry"}
      className="min-w-0 rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold uppercase tracking-widest text-cyan-300">
        <span>
          {inHindi ? "डेमो · कोई कॉल नहीं जाएगी" : "Sample · No live contact"}
        </span>
        <button
          type="button"
          lang={inHindi ? "en" : "hi"}
          onClick={() => setInHindi(!inHindi)}
          className="min-h-11 rounded-full border border-slate-600 px-4 text-sm font-medium text-white hover:bg-slate-800"
        >
          {inHindi ? "English" : "हिन्दी"}
        </button>
      </div>
      <h2 className="mt-6 text-2xl font-semibold">
        {inHindi ? "नोएडा में 3 BHK" : "3 BHK in Noida"}
      </h2>
      <p className="mt-2 text-slate-300">
        {inHindi
          ? "₹95 लाख से ₹1.1 करोड़ · तीन महीने में खरीदना है"
          : "₹95 lakh to ₹1.1 crore · Buying in 3 months"}
      </p>
      <p className="mb-3 mt-7 text-sm font-medium">
        {inHindi ? "खरीदार ने क्या पूछा?" : "What did the buyer ask for?"}
      </p>
      <div className="flex flex-wrap gap-2">
        {examples.map(([name], i) => (
          <button
            type="button"
            key={name}
            aria-pressed={i === choice}
            onClick={() => setChoice(i)}
            className={`rounded-xl border px-3 py-3 text-sm font-medium ${i === choice ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-slate-600 hover:border-cyan-300"}`}
          >
            {name}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-5 rounded-2xl bg-slate-950 p-5">
        <p className="text-lg">“{quote}”</p>
        <p className="mt-4 text-sm font-semibold text-emerald-300">{status}</p>
        <p className="mt-2 text-sm leading-6 text-slate-300">{action}</p>
      </div>
    </section>
  );
}
