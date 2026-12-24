// One turn per tap. This module never chooses a remote recognizer or voice.
type Recognition = {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onspeechstart?: () => void;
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
  | "clipMissing"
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
  private awaitingMic = false;
  private selected?: SpeechSynthesisVoice;
  private recording?: HTMLAudioElement;
  private playbackVersion = 0;
  watchVoices(update: (voices: SpeechSynthesisVoice[]) => void) {
    const synth = this.device.speechSynthesis;
    const list = () => update((synth?.getVoices() ?? [])
      .filter(v => v.localService && /^hi(?:[-_]|$)/i.test(v.lang)));
    list();
    synth?.addEventListener?.("voiceschanged", list);
    return () => synth?.removeEventListener?.("voiceschanged", list);
  }
  pin(voice: SpeechSynthesisVoice) {
    this.stop();
    this.selected = voice;
  }
  interrupt() {
    this.playbackVersion++;
    const media = this.recording;
    this.recording = undefined;
    media?.pause();
    const wasSpeaking = this.speaking;
    this.speaking = false;
    if (wasSpeaking) this.device.speechSynthesis?.cancel();
  }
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
    this.awaitingMic = false;
    this.interrupt();
    try {
      mic?.abort();
    } catch {
      /* The recognizer may have ended already. */
    }
    if (!silent) this.status(reason);
  }
  speak(text: string, rate = 1, clip?: string | null) {
    this.stop();
    const id = this.playbackVersion;
    const done = (state: VoiceState) => {
      if (id !== this.playbackVersion) return;
      this.speaking = false;
      this.recording = undefined;
      if (this.mic || this.awaitingMic) return;
      this.stop(state);
    };
    this.timer = setTimeout(() => this.stop("retry"), 60000);
    try {
      if (clip !== undefined) {
        if (!clip?.startsWith("data:audio/mpeg;base64,")) return this.stop("clipMissing");
        const audio = new Audio(clip);
        this.recording = audio;
        audio.preservesPitch = true;
        audio.playbackRate = rate;
        audio.onended = () => done("idle");
        audio.onerror = () => done("noVoice");
        this.status("speaking");
        void audio.play().catch(() => done("noVoice"));
        return;
      }
      const synth = this.device.speechSynthesis;
      const Utterance = this.device.SpeechSynthesisUtterance;
      if (!synth || !Utterance) return this.stop("noVoice");
      this.selected ??= localHindi(this.device);
      const pinned = this.selected;
      const voice = pinned && synth.getVoices().find((v) =>
        v.localService && /^hi(?:[-_]|$)/i.test(v.lang) &&
        (v === pinned || (pinned.voiceURI && v.voiceURI === pinned.voiceURI &&
          v.name === pinned.name && v.lang === pinned.lang)));
      if (!voice) return this.stop("noVoice");
      const line = new Utterance(hindiPlayback(text));
      line.voice = voice;
      line.lang = voice.lang;
      line.rate = rate;
      line.pitch = 1;
      line.onend = () => done("idle");
      line.onerror = () => done("noVoice");
      this.speaking = true;
      this.status("speaking");
      synth.speak(line);
    } catch {
      this.stop("noVoice");
    }
  }
  async listen(accept: (text: string) => void, overlap = false) {
    // Overlap is explicitly requested for this turn only. Speech start stops
    // playback without aborting the recognizer that must capture the reply.
    if (!overlap || this.mic) this.stop();
    else {
      clearTimeout(this.timer);
      this.version++;
    }
    const id = this.version;
    const Engine =
      this.device.SpeechRecognition ?? this.device.webkitSpeechRecognition;
    if (!this.device.isSecureContext || !Engine?.available)
      return this.stop("noMic");
    this.awaitingMic = true;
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
      this.awaitingMic = false;
      mic.onspeechstart = () => {
        if (id === this.version) this.interrupt();
      };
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
