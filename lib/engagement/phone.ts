export function indianMobile(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const match = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(input.replace(/[\s()-]/g, ""));
  return match ? "+91" + match[1] : null;
}
