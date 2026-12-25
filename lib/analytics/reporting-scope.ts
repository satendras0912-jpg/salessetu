// Scoped pilot. A reviewed marker is separate from lead lifecycle and consent.
// Never infer QA from a contact's name, phone number or incoming campaign string.
export const KR_WORKSPACE = "89bbcdc7-b930-41d4-b4e8-790f425f8e9c";
export const SALES_ROWS =
  "metadata->>kr_report_group.is.null,metadata->>kr_report_group.neq.test";

export function krSourceLabel(utm: unknown, source: unknown, route: unknown) {
  const clean = (s: unknown) => typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "";
  return clean(utm) || clean(source) ||
    (route === "kavyarpit-web" ? "Website · channel unknown" : "Unattributed");
}
