// One turn per tap. This module never chooses a remote recognizer or voice.
type Recognition = {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type Engine = {
  new (): Recognition;
  available?: (options: {
    langs: string[];
    processLocally: true;
  }) => Promise<string>;
};
type Device = {
  isSecureContext: boolean;
  SpeechRecognition?: Engine;
  webkitSpeechRecognition?: Engine;
  speechSynthesis?: SpeechSynthesis;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
};
export type VoiceState =
  | "idle"
  | "checking"
  | "speaking"
  | "listening"
  | "noMic"
  | "noVoice"
  | "blocked"
  | "retry"
  | "tooLong"
  | "pack";
const locale = "hi-IN";

// Normalize only common spoken property units. Keep the buyer's transcript intact.
export function spokenUnits(text: string) {
  return text.replace(
    /(दो|तीन|चार|पाँच|पांच|[2-5२-५])\s*(?:बी\s*एच\s*के|बीएचके|bhk|बेडरूम)/gi,
    (_, word: string) =>
      ((
        ({ दो: "2", तीन: "3", चार: "4", पाँच: "5", पांच: "5" }) as Record<
          string,
          string
        >
      )[word] ?? word) + " BHK",
  );
}

export function hindiPlayback(text: string) {
  return text
    .replace(/₹([\d.]+) Cr\b/g, "$1 करोड़")
    .replace(/₹([\d.]+) lakh\b/g, "$1 लाख")
    .replace(/\bBHK\b/g, "बी एच के")
    .replace(
      /Kavyarpit Realty Pvt Ltd/g,
      "काव्यार्पित रियल्टी प्राइवेट लिमिटेड",
    )
    .replace(/\bSKA\b/g, "एस के ए")
    .replace(/\bSG\b/g, "एस जी")
    .replace(/\bRERA\b/g, "रेरा");
}
function localHindi(device: Device) {
  return device.speechSynthesis
    ?.getVoices()
    .find((v) => v.localService && /^hi(?:[-_]|$)/i.test(v.lang));
}

// A capability check only. Never request microphone permission or start playback.
export async function checkHindi(device: Device) {
  const Engine = device.SpeechRecognition ?? device.webkitSpeechRecognition;
  let recognition = "उपलब्ध नहीं";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    localHindi(device); // Let the browser populate the voice list.
    if (device.isSecureContext && Engine?.available) {
      const result = await Promise.race([
        Engine.available({ langs: [locale], processLocally: true }),
        new Promise<string>((resolve) => {
          timer = setTimeout(() => resolve("timeout"), 8000);
        }),
      ]);
      if (result === "available" && "processLocally" in new Engine())
        recognition = "उपलब्ध";
      if (result === "downloadable" || result === "downloading")
        recognition = "भाषा पैक तैयार नहीं है";
      if (result === "timeout") recognition = "फिर जाँचें";
    }
  } catch {
    recognition = "जाँच नहीं हो सकी";
  } finally {
    clearTimeout(timer);
  }
  let playback = "उपलब्ध नहीं";
  try {
    if (device.SpeechSynthesisUtterance && localHindi(device))
      playback = "उपलब्ध";
  } catch {
    playback = "जाँच नहीं हो सकी";
  }
  return `हिन्दी पहचान · ${recognition}। हिन्दी आवाज़ · ${playback}।`;
}

export class HindiPractice {
  private version = 0;
  private mic?: Recognition;
  private speaking = false;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private device: Device,
    private status: (s: VoiceState) => void,
  ) {}
  // Invalidate outstanding async checks and native events before releasing devices.
  stop(reason: VoiceState = "idle", silent = false) {
    this.version++;
    clearTimeout(this.timer);
    const mic = this.mic;
    this.mic = undefined;
    const wasSpeaking = this.speaking;
    this.speaking = false;
    try {
      mic?.abort();
    } catch {
      /* The recognizer may have ended already. */
    }
    if (wasSpeaking) this.device.speechSynthesis?.cancel();
    if (!silent) this.status(reason);
  }
  speak(text: string) {
    this.stop();
    const id = this.version;
    const synth = this.device.speechSynthesis;
    const Utterance = this.device.SpeechSynthesisUtterance;
    if (!synth || !Utterance) return this.stop("noVoice");
    try {
      const voice = localHindi(this.device);
      if (!voice) return this.stop("noVoice");
      const line = new Utterance(hindiPlayback(text));
      line.voice = voice;
      line.lang = voice.lang;
      line.rate = 0.94;
      const done = (s: VoiceState) => {
        if (id !== this.version) return;
        this.speaking = false;
        this.stop(s);
      };
      line.onend = () => done("idle");
      line.onerror = () => done("noVoice");
      this.speaking = true;
      this.status("speaking");
      this.timer = setTimeout(() => this.stop("retry"), 60000);
      synth.speak(line);
    } catch {
      this.stop("noVoice");
    }
  }
  async listen(accept: (text: string) => void) {
    this.stop();
    const id = this.version;
    const Engine =
      this.device.SpeechRecognition ?? this.device.webkitSpeechRecognition;
    if (!this.device.isSecureContext || !Engine?.available)
      return this.stop("noMic");
    this.status("checking");
    this.timer = setTimeout(() => this.stop("retry"), 12000);
    try {
      const availability = await Engine.available({
        langs: [locale],
        processLocally: true,
      });
      if (id !== this.version) return;
      if (availability !== "available")
        return this.stop(
          availability === "downloadable" || availability === "downloading"
            ? "pack"
            : "noMic",
        );
      const mic = new Engine();
      if (!("processLocally" in mic)) return this.stop("noMic");
      mic.processLocally = true;
      if (mic.processLocally !== true) return this.stop("noMic");
      mic.lang = locale;
      mic.continuous = false;
      mic.interimResults = false;
      this.mic = mic;
      mic.onresult = (event) => {
        if (id !== this.version) return;
        const row = event.results[0];
        if (!row?.isFinal) return;
        const text = row[0]?.transcript?.trim();
        if (!text) return this.stop("retry");
        if (text.length > 360 || spokenUnits(text).length > 360)
          return this.stop("tooLong");
        this.stop();
        accept(text);
      };
      mic.onend = () => {
        if (id === this.version) this.stop("retry");
      };
      mic.onerror = (event) => {
        if (id !== this.version) return;
        this.stop(
          /not-allowed|audio-capture/.test(event.error)
            ? "blocked"
            : event.error === "language-not-supported"
              ? "noMic"
              : "retry",
        );
      };
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.stop("retry"), 20000);
      this.status("listening");
      mic.start();
    } catch (error) {
      if (id === this.version)
        this.stop(
          error instanceof Error && error.name === "NotAllowedError"
            ? "blocked"
            : "noMic",
        );
    }
  }
}
