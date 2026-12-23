export type Assets = { waba_id: string; phone_number_id: string };
export function validAssets(value: unknown): value is Assets {
  if (!value || typeof value !== "object") return false;
  const a = value as Assets;
  return [a.waba_id, a.phone_number_id].every(
    (v) => typeof v === "string" && /^[0-9]{4,32}$/.test(v),
  );
}
export function signupEvent(
  origin: string,
  raw: unknown,
): Assets | "cancel" | "error" | null {
  if (
    ![
      "https://www.facebook.com",
      "https://web.facebook.com",
      "https://business.facebook.com",
      "https://facebook.com",
    ].includes(origin)
  )
    return null;
  try {
    const event = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (event?.type !== "WA_EMBEDDED_SIGNUP") return null;
    if (event.event === "CANCEL") return "cancel";
    if (event.event === "ERROR") return "error";
    if (!String(event.event).startsWith("FINISH")) return null;
    const a = event.data;
    if (
      event.event !== "FINISH" ||
      !validAssets(a) ||
      "waba_ids" in a ||
      "phone_number_ids" in a
    )
      return "error";
    return { waba_id: a.waba_id, phone_number_id: a.phone_number_id };
  } catch {
    return null;
  }
}
