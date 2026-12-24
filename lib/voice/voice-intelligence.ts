import type { Exchange } from "./conversation";
import type { Style } from "./adaptive";

// Only exact transcript matches can play a private recording. No fuzzy
// substitution for a different budget, location, day, or form of address.
export type VoiceBank = Record<string, string>;
export function readBank(raw: string): VoiceBank {
  if (raw.length > 6000000) throw Error("Oversize");
  const data = JSON.parse(raw);
  if (!data || Array.isArray(data) || typeof data !== "object") throw Error("Invalid");
  const entries = Object.entries(data);
  if (!entries.length || entries.length > 100 || entries.some(([line, clip]) =>
    !line.trim() || line.length > 360 || typeof clip !== "string" ||
    !/^data:audio\/mpeg;base64,[a-zA-Z0-9+/]+=*$/.test(clip))) throw Error("Invalid audio");
  return data;
}
export const paceOf = (s: Style) => s.calm || s.pace === "slow" ? 0.9 : s.pace === "quick" ? 1.07 : 1;

// Match wording to the Hindi recordings. Never replace a factual or objection reply.
export function spokenTurn(turn: Exchange): Exchange {
  const { style, next, profile } = turn.state;
  if (!style || style.language !== "hi" || style.calm ||
      style.title === "sir" || style.title === "maam") return turn;
  const female = style.form === "feminine";
  const known = style.form !== "neutral";
  let reply = turn.reply;
  if (/^(जी, )?घर अपने रहने के लिए .*निवेश के लिए\?$/.test(reply))
    reply = "जी, अपने रहने के लिए या इन्वेस्टमेंट के लिए?";
  else if (known && /^(जी, )?आप किस लोकेशन में घर देख रह[ेी] हैं\?$/.test(reply))
    reply = female ? "आप किस लोकेशन में प्रॉपर्टी देख रही हैं?" : "आप किस लोकेशन में घर लेना चाहेंगे?";
  else if (/^(जी, )?(आपका कुल बजट कितना है|कुल कितना बजट रखना चाहेंग[ेी])\?$/.test(reply))
    reply = "तो आपका कुल बजट कितना है?";
  else if (known && /^(जी, )?कब तक घर लेने का प्लान है\?$/.test(reply))
    reply = female ? "जी, और आप कब तक लेने की सोच रही हैं?" : "जी, और आप कब तक घर लेना चाहेंगे?";
  else if (known && /^किस समय आना चाहेंग[ेी]\?$/.test(reply))
    reply = female ? "कितने बजे आना चाहेंगी?" : "कितने बजे आएँगे?";
  else if (next === "Visit interest only" && profile.when?.endsWith(" सुबह 11 बजे"))
    reply = "जी, ग्यारह बजे।";
  if (style.title === "ji" && !reply.startsWith("जी") && reply !== turn.reply)
    return turn;
  return { ...turn, reply };
}

// An illustrative duration, not a carrier meter. Excludes pauses, retries and taxes.
export function speechSeconds(text: string, wordsPerMinute = 145) {
  return Math.ceil((text.trim().split(/\s+/).filter(Boolean).length * 60) / wordsPerMinute);
}
export function estimate(seconds: number, rate: string) {
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(rate) || !Number(rate)) return null;
  return (seconds / 60 * Number(rate)).toFixed(2);
}
