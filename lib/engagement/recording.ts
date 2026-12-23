import "server-only";
import { seal, unseal } from "./embedded";
import type { reviewAccess } from "./review";

type Access = NonNullable<Awaited<ReturnType<typeof reviewAccess>>>;
const binding = (c: Access) => ({
  organization_id: c.org,
  app_id: c.cfg.app,
  waba_id: c.route.waba,
  sender_id: c.route.sender,
  display_number: c.route.number,
});
export async function sessionKey(
  c: Access,
  code: string,
  kind: "code" | "token",
) {
  if (
    typeof code !== "string" ||
    code.length < 30 ||
    code.length > 4096 ||
    /\s/.test(code)
  )
    throw Error();
  let token: string;
  if (kind === "code") {
    const params = new URLSearchParams({
      client_id: c.cfg.app,
      client_secret: c.cfg.secret,
      code,
    });
    const reply = await fetch(
      "https://graph.facebook.com/" +
        c.cfg.version +
        "/oauth/access_token?" +
        params,
      {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!reply.ok) throw Error();
    token = (await reply.json()).access_token;
  } else if (kind === "token") token = code;
  else throw Error();
  if (typeof token !== "string" || !/^[A-Za-z0-9_.~-]{40,4096}$/.test(token))
    throw Error();
  return seal(
    binding(c),
    JSON.stringify({ id: c.data.id, exp: Date.now() + 900000, token }),
    c.cfg.key,
  );
}
export function recordingCredential(c: Access, key: string) {
  if (typeof key !== "string" || key.length > 8000) throw Error();
  const a = JSON.parse(unseal(binding(c), key, c.cfg.key));
  if (
    a.id !== c.data.id ||
    !(a.exp > Date.now()) ||
    typeof a.token !== "string"
  )
    throw Error();
  return a.token as string;
}
