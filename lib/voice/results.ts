// Bolna GET /executions/{id} reports seconds and US cents, including fractional cents.
export function usageFields(data: Record<string, unknown>) {
  const duration = data.conversation_duration,
    cents = data.total_cost;
  const cost =
    typeof cents === "number" &&
    Number.isFinite(cents) &&
    cents >= 0 &&
    cents < 1e9
      ? Math.round(cents * 100) / 10000
      : null;
  return {
    requested_call_duration_seconds:
      typeof duration === "number" &&
      Number.isFinite(duration) &&
      duration >= 0 &&
      duration <= 86400
        ? Math.ceil(duration)
        : null,
    requested_provider_cost: cost,
    requested_provider_currency: cost === null ? null : "USD",
  };
}

export function protectedText(value: unknown) {
  if (typeof value !== "string") return "";
  return value
    .replace(
      /https?:\/\/\S+|\S+@\S+|(?:\+?\d[ ().-]*){4,}|\b[A-Z]{5}\d{4}[A-Z]\b/gi,
      "[hidden]",
    )
    .slice(0, 6000)
    .trim();
}

export function transcriptAllowed(
  c: {
    consent_status: string;
    withdrawn_at: string | null;
    created_at: string;
    expires_at: string | null;
    evidence_data: { transcript_allowed?: boolean } | null;
  },
  reservedAt: string,
) {
  return (
    c.consent_status === "granted" &&
    c.withdrawn_at === null &&
    c.evidence_data?.transcript_allowed === true &&
    Date.parse(c.created_at) <= Date.parse(reservedAt) &&
    (c.expires_at === null || Date.parse(c.expires_at) > Date.now())
  );
}
