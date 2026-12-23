import { indianMobile } from "@/lib/engagement/phone";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { owner, channel, testPermit, waPage } from "@/lib/engagement/workspace";
import EmbeddedSignup from "./EmbeddedSignup";
import { rollout } from "@/lib/engagement/embedded";
import { manageWhatsApp } from "./actions";

export const dynamic = "force-dynamic";
type Query = Record<string, string | undefined>;
const card =
  "min-w-0 rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-6";
const field =
  "mt-1 block w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2.5 text-base text-white";
const button =
  "rounded-xl bg-emerald-300 px-4 py-2.5 font-semibold text-slate-950 hover:bg-emerald-200";
const quiet = "text-sm font-medium text-emerald-300 hover:underline";
const date = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    day: "numeric",
    year: "numeric",
  }) + " IST";
const notices = new Map([
  ["access", "No message sent. Check temporary access to this test sender."],
  [
    "unverified",
    "No message sent. Meta could not confirm the approved hello_world template in en_US.",
  ],
  [
    "blocked",
    "Test unavailable or already claimed. Check the inbox before continuing.",
  ],
  [
    "review",
    "Check Meta and the inbox for the original test result. Do not resend.",
  ],
  [
    "accepted",
    "Meta accepted the test. Open the conversation for delivery status.",
  ],
  [
    "requested",
    "Number saved for review. The current WhatsApp provider is unchanged.",
  ],
  ["connected", "Number matched with Meta. Sync templates to continue."],
  [
    "paused",
    "Outgoing messages paused. Inbound replies and opt-outs remain available.",
  ],
  ["enabled", "Manual sending enabled for eligible leads."],
  ["synced", "WhatsApp Manager templates refreshed."],
  ["reviewed", "Conversation marked as read."],
  [
    "conflict",
    "That draft already exists or has changed. Open the latest draft to edit it.",
  ],
  ["draft", "Draft saved only in this workspace."],
  ["discarded", "Local draft removed."],
  ["pending", "Check sender access and template approval first."],
  ["invalid", "Check the format of the number, template name or language."],
  [
    "number",
    "The configured phone must match the number requested by this owner.",
  ],
  [
    "error",
    "Could not finish that action. Refresh the page and check your workspace settings.",
  ],
]);
function Fields({ org, task, id }: { org: string; task: string; id?: string }) {
  return (
    <>
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="task" value={task} />
      {id && <input type="hidden" name="id" value={id} />}
    </>
  );
}
const fail = (
  <p role="alert" className={card}>
    Unable to load this section. Refresh before making changes.
  </p>
);
type Status = Awaited<ReturnType<typeof channel>>;
type Thread = {
  thread_id: string;
  phone: string;
  latest_state: string;
  preview: string | null;
  last_at: string;
  unread: number;
  stopped: boolean;
  total: number;
};
const phoneLabel = (phone: string) =>
  phone.replace(/^(\+91)(\d{5})(\d{5})$/, "$1 $2 $3");
function pageNum(v?: string) {
  return v && /^\d{1,5}$/.test(v) ? Number(v) : 0;
}
async function Inbox({
  org,
  actor,
  p,
  linked,
}: {
  org: string;
  actor: string;
  p: Query;
  linked: boolean;
}) {
  const bucket =
    p.bucket === "unread" || p.bucket === "stop" ? p.bucket : "all";
  const digits = p.digits && /^\d{1,4}$/.test(p.digits) ? p.digits : "";
  const page = pageNum(p.page);
  const db = createAdminClient();
  const result = await db.rpc("workspace_whatsapp_inbox", {
    org,
    actor,
    bucket,
    digits,
    page_no: page,
  });
  if (result.error) return fail;
  const rows: Thread[] = result.data ?? [];
  const base = waPage + "?view=inbox&bucket=" + bucket + "&digits=" + digits;
  const list = base + "&page=" + page;
  const selected = rows.find((row) => row.thread_id === p.thread);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(19rem,2fr)_minmax(0,3fr)]">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Conversations</h2>
          <Link className={quiet} href={list}>
            Refresh
          </Link>
        </div>
        <form action={waPage} className="my-4 flex items-end gap-2">
          <input type="hidden" name="bucket" value={bucket} />
          <label className="min-w-0 grow text-sm text-slate-300">
            Find by up to 4 digits
            <input
              className={field}
              inputMode="numeric"
              pattern="[0-9]{1,4}"
              maxLength={4}
              name="digits"
              defaultValue={digits}
              placeholder="Phone digits"
            />
          </label>
          <button className={button}>Find</button>
        </form>
        <div className="flex flex-wrap gap-2 pb-4">
          {[
            ["all", "All"],
            ["unread", "Unread"],
            ["stop", "Opted out"],
          ].map(([key, label]) => (
            <Link
              key={key}
              className={
                "rounded-full px-3 py-1.5 text-sm " +
                (key === bucket
                  ? "bg-emerald-300 text-slate-950"
                  : "bg-slate-800 text-slate-200")
              }
              href={waPage + "?bucket=" + key + "&digits=" + digits}
            >
              {label}
            </Link>
          ))}
        </div>
        {!rows.length && (
          <div className="space-y-2 border-t border-slate-700 pt-5">
            <p>
              {digits || bucket !== "all" || page
                ? "No matching conversations"
                : "No conversations yet"}
            </p>
            <p className="text-sm leading-6 text-slate-400">
              {digits || bucket !== "all" || page ? (
                <Link className={quiet} href={waPage}>
                  Clear filters
                </Link>
              ) : linked ? (
                "New messages from this sender will appear here, including first-time enquiries."
              ) : (
                "Connect this workspace’s number to start receiving replies."
              )}
            </p>
          </div>
        )}
        {rows.map((r) => (
          <Link
            key={r.thread_id}
            href={list + "&thread=" + r.thread_id + "#conversation"}
            className={
              "block rounded-xl border-t border-slate-800 px-3 py-4 hover:bg-slate-800 " +
              (selected === r ? "bg-slate-800" : "")
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{phoneLabel(r.phone)}</span>
              {r.unread > 0 && (
                <span className="rounded-full bg-emerald-300 px-2 py-0.5 text-xs text-slate-950">
                  {r.unread} new
                </span>
              )}
            </div>
            <p className="mt-1 truncate text-sm text-slate-300">
              {r.preview || r.latest_state}
            </p>
            <p className="mt-2 text-xs text-slate-400">
              {r.stopped && (
                <span className="text-amber-200">Opted out · </span>
              )}
              {date(r.last_at)}
            </p>
          </Link>
        ))}
        <div className="flex justify-between gap-4 pt-3">
          {page > 0 && (
            <Link className={quiet} href={base + "&page=" + (page - 1)}>
              Newer
            </Link>
          )}
          {rows[0]?.total > (page + 1) * 20 && (
            <Link className={quiet} href={base + "&page=" + (page + 1)}>
              Older
            </Link>
          )}
        </div>
      </section>
      {selected ? (
        <Conversation
          org={org}
          row={selected}
          href={list + "&thread=" + selected.thread_id}
          page={pageNum(p.history)}
        />
      ) : (
        <section className={card + " space-y-3"}>
          <h2 className="text-xl font-semibold">
            {p.thread
              ? "Refresh the conversation list"
              : rows.length
                ? "Select a conversation"
                : "Your workspace inbox"}
          </h2>
          <p className="text-slate-300">
            {p.thread
              ? "This thread changed or is outside the current filter. Choose it again to see the latest message."
              : "Review replies, delivery updates and opt-outs here. A first enquiry can appear without a matching buyer record."}
          </p>
          <p className="text-sm text-slate-400">
            Open a matched buyer to send an approved follow-up. New enquiries
            never grant permission to send marketing messages.
          </p>
          <Link className={quiet} href={waPage + "?view=templates"}>
            View templates →
          </Link>
        </section>
      )}
    </div>
  );
}
async function Conversation({
  org,
  row,
  href,
  page,
}: {
  org: string;
  row: Thread;
  href: string;
  page: number;
}) {
  const db = createAdminClient();
  const result = await db
    .from("engagement_messages")
    .select("id,state,body,template,wa_language,created_at,lead_id")
    .eq("organization_id", org)
    .eq("channel", "whatsapp")
    .eq("phone", row.phone)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * 40, page * 40 + 40);
  if (result.error) return fail;
  const events = result.data.slice(0, 40);
  const buyer = events[0]?.lead_id;
  const lead = buyer
    ? (
        await (
          await createClient()
        )
          .from("leads")
          .select("id,full_name,whatsapp_number")
          .eq("organization_id", org)
          .eq("id", buyer)
          .is("deleted_at", null)
          .maybeSingle()
      ).data
    : null;
  const matched = lead && indianMobile(lead.whatsapp_number) === row.phone;
  return (
    <section id="conversation" className={card + " space-y-5"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{phoneLabel(row.phone)}</h2>
          {matched ? (
            <Link className={quiet} href={"/dashboard/leads/" + lead.id}>
              {lead.full_name || "View buyer"} →
            </Link>
          ) : (
            <p className="text-sm text-slate-400">No confirmed buyer match</p>
          )}
        </div>
        {row.unread > 0 && (
          <form action={manageWhatsApp}>
            <Fields org={org} task="review" id={row.thread_id} />
            <button className={quiet}>Mark as read</button>
          </form>
        )}
      </header>
      {row.stopped && (
        <p className="rounded-xl bg-amber-400/10 p-3 text-amber-200">
          Opted out · WhatsApp follow-ups blocked
        </p>
      )}
      {result.data.length > 40 && (
        <Link
          className={quiet}
          href={href + "&history=" + (page + 1) + "#conversation"}
        >
          Older messages
        </Link>
      )}
      <ol className="space-y-3">
        {events.reverse().map((m) => {
          const incoming = m.state === "reply" || m.state === "stop";
          return (
            <li
              key={m.id}
              className={
                "max-w-[92%] rounded-2xl px-4 py-3 " +
                (incoming ? "bg-slate-800" : "ml-auto bg-emerald-950")
              }
            >
              <p className="whitespace-pre-wrap break-words">
                {m.state === "stop"
                  ? "Opted out"
                  : incoming
                    ? m.body
                    : [m.template, m.wa_language].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                {incoming ? "Received" : m.state} · {date(m.created_at)}
              </p>
            </li>
          );
        })}
      </ol>
      {page > 0 && (
        <Link
          className={quiet}
          href={href + "&history=" + (page - 1) + "#conversation"}
        >
          Newer messages
        </Link>
      )}
    </section>
  );
}
async function Templates({
  org,
  status,
  p,
}: {
  org: string;
  status: Status;
  p: Query;
}) {
  const page = pageNum(p.page);
  const library = await createAdminClient()
    .from("whatsapp_templates")
    .select("id,name,language,body,state,source,updated_at")
    .eq("organization_id", org)
    .order("updated_at", { ascending: false })
    .order("id")
    .range(page * 20, page * 20 + 20);
  if (library.error) return fail;
  const edit = library.data.find(
    (t) => t.source === "draft" && t.id === p.edit,
  );
  const link = waPage + "?view=templates&page=";
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
      <section className={card + " space-y-4"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Message library</h2>
          {status.canSync && (
            <form action={manageWhatsApp}>
              <Fields org={org} task="sync" />
              <button className={button}>Sync from Meta</button>
            </form>
          )}
        </div>
        <p className="text-sm leading-6 text-slate-300">
          {status.canSync
            ? "Sync to refresh approved, pending and rejected templates. Only approved fixed text can be sent."
            : "Connect this workspace’s Meta credentials to sync templates. You can prepare drafts now."}
        </p>
        {!library.data.length && <p>No templates on this page.</p>}
        {library.data.slice(0, 20).map((t) => (
          <article
            key={t.id}
            className="space-y-3 border-t border-slate-700 pt-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="break-all font-medium">
                {t.name} · {t.language}
              </h3>
              <span
                className={
                  "rounded-lg px-2 py-1 text-xs capitalize " +
                  (t.state === "approved"
                    ? "bg-emerald-900 text-emerald-100"
                    : "bg-slate-800 text-slate-200")
                }
              >
                {t.source === "sample" ? "Meta test only" : t.state}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-300">
              {t.body}
            </p>
            {t.state === "unsupported" && (
              <p className="text-sm text-amber-200">
                This format needs additional fields or media. Sending is
                disabled.
              </p>
            )}
            {t.source === "draft" && (
              <div className="flex gap-4">
                <Link
                  className={quiet}
                  href={link + page + "&edit=" + t.id + "#editor"}
                >
                  Edit
                </Link>
                <details className="text-sm text-slate-400">
                  <summary className="cursor-pointer">Discard</summary>
                  <form action={manageWhatsApp}>
                    <Fields org={org} task="discard" id={t.id} />
                    <input type="hidden" name="version" value={t.updated_at} />
                    <button className="mt-2 text-rose-300">
                      Confirm discard draft
                    </button>
                  </form>
                </details>
              </div>
            )}
          </article>
        ))}
        <div className="flex gap-5">
          {page > 0 && (
            <Link className={quiet} href={link + (page - 1)}>
              Previous
            </Link>
          )}
          {library.data.length > 20 && (
            <Link className={quiet} href={link + (page + 1)}>
              More templates
            </Link>
          )}
        </div>
      </section>
      <form
        key={edit?.id ?? "create"}
        action={manageWhatsApp}
        id="editor"
        className={card + " space-y-4"}
      >
        <Fields org={org} task="draft" id={edit?.id} />
        {edit && <input type="hidden" name="version" value={edit.updated_at} />}
        <h2 className="text-lg font-semibold">
          {edit ? "Edit draft" : "New draft"}
        </h2>
        <label className="block text-sm">
          Template name
          <input
            className={field}
            name="name"
            pattern="[a-z0-9_]+"
            required
            maxLength={128}
            placeholder="property_follow_up"
            defaultValue={edit?.name}
            readOnly={!!edit}
          />
        </label>
        <label className="block text-sm">
          Language code
          <input
            name="language"
            className={field}
            placeholder="hi, en or en_US"
            required
            maxLength={6}
            defaultValue={edit?.language ?? "hi"}
            readOnly={!!edit}
          />
        </label>
        <label className="block text-sm">
          Message
          <textarea
            className={field}
            required
            name="body"
            rows={6}
            maxLength={1024}
            defaultValue={edit?.body}
            placeholder="Write a follow-up without personal details."
          />
        </label>
        <p className="text-sm leading-6 text-slate-400">
          Drafts stay in this workspace. Submit the final text in WhatsApp
          Manager, then sync after review.
        </p>
        <div className="flex items-center gap-4">
          <button className={button}>Save draft</button>
          {edit && (
            <Link className={quiet} href={link + page}>
              Cancel
            </Link>
          )}
        </div>
      </form>
    </div>
  );
}
async function NumberSetup({
  org,
  actor,
  status,
}: {
  org: string;
  actor: string;
  status: Status;
}) {
  const grant = await testPermit(org, actor, status);
  const a = status.account;
  const signup = !a && !status.canConnect ? rollout(org) : null;
  const request = await createAdminClient()
    .from("whatsapp_requests")
    .select("requested_number")
    .eq("organization_id", org)
    .maybeSingle();
  if (request.error) return fail;
  const number = request.data?.requested_number;
  const eligible = signup && (!number || number === signup.number);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <section className={card + " space-y-4"}>
        <h2 className="text-lg font-semibold">Sending number</h2>
        {eligible && signup ? (
          <p className="text-slate-300">
            Use Connect with Meta to verify {phoneLabel(signup.number)}. No
            messages are sent during registration.
          </p>
        ) : a ? (
          <>
            <p className="text-2xl font-medium">
              {phoneLabel(a.display_number)}
            </p>
            <p className="text-slate-300">
              {a.sandbox ? "Meta test number" : "Business number"} ·{" "}
              {status.paired
                ? "Workspace matched"
                : "Configuration needs review"}
            </p>
            <p className="text-sm text-slate-400">
              Templates{" "}
              {a.synced_at
                ? "last synced " + date(a.synced_at)
                : "not synced yet"}
            </p>
            {!status.canSync && (
              <p className="text-sm leading-6 text-amber-200">
                Meta access is missing or expired. Ask support to renew it
                before syncing templates or sending.
              </p>
            )}
            {grant && (
              <form
                action={manageWhatsApp}
                autoComplete="off"
                className="space-y-4 border-t border-slate-700 pt-4"
              >
                <Fields org={org} task="sandbox" id={grant.id} />
                <h3 className="font-semibold">One-time sandbox test</h3>
                <p className="text-sm text-slate-300">
                  Send hello_world (en_US) to {phoneLabel(grant.phone)} only.
                  Expires {date(grant.expires_at)}. Customer sending stays
                  paused.
                </p>
                <label className="block text-sm">
                  Temporary Meta test token
                  <input
                    className={field}
                    required
                    type="password"
                    name="credential"
                    minLength={40}
                    maxLength={4096}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
                <p className="text-sm text-slate-400">
                  Use a temporary token for this test account only. SalesSetu
                  uses it for this request and does not save it.
                </p>
                <label className="block text-sm">
                  <input type="checkbox" name="confirm" value="yes" required />{" "}
                  This test recipient agreed to one Hello World message.
                </label>
                <button className={button}>Send one test message</button>
              </form>
            )}
            {a.send_enabled && (
              <form action={manageWhatsApp}>
                <Fields org={org} task="pause" />
                <button className={button}>Pause sending</button>
              </form>
            )}
            {status.canEnable && !a.send_enabled && (
              <form action={manageWhatsApp} className="space-y-3">
                <Fields org={org} task="enable" />
                <input type="hidden" name="sender" value={a.sender_id} />
                <label className="block">
                  <input type="checkbox" name="confirm" value="yes" required />{" "}
                  Enable manual template sends{" "}
                  {a.sandbox
                    ? "to the authorized test recipient"
                    : "to approved, opted-in leads"}
                  .
                </label>
                <button className={button}>Enable manual sending</button>
              </form>
            )}
          </>
        ) : (
          <>
            <form action={manageWhatsApp} className="space-y-4">
              <Fields org={org} task="request" />
              <label className="block text-sm">
                Business number with country code
                <input
                  required
                  className={field}
                  name="number"
                  placeholder="+91…"
                  maxLength={22}
                  defaultValue={number}
                  type="tel"
                />
              </label>
              <label className="block text-sm">
                <input required type="checkbox" name="confirm" value="yes" /> I
                am authorized to connect this number to this workspace.
              </label>
              <button className={button}>
                {number ? "Update request" : "Request setup"}
              </button>
            </form>
            {number && (
              <p className="text-slate-300">
                Requested {phoneLabel(number)}. The SalesSetu team must
                configure the matching Meta account on the server.
              </p>
            )}
            {status.canConnect && number && (
              <form action={manageWhatsApp}>
                <Fields org={org} task="connect" />
                <input type="hidden" name="confirm" value="yes" />
                <button className={button}>
                  Verify ownership with Meta and connect
                </button>
              </form>
            )}
          </>
        )}
      </section>
      <section className={card + " space-y-4"}>
        {eligible && signup ? (
          <EmbeddedSignup key={org} org={org} number={signup.number} />
        ) : (
          <div className="space-y-2 rounded-xl border border-slate-600 p-4">
            <h3 className="font-semibold">Connect with Meta</h3>
            <p className="text-sm text-slate-300">
              {a
                ? !a.enabled
                  ? "Setup needs review. Do not register again. Contact support."
                  : a.sandbox
                    ? "Test number protected. Embedded Signup cannot replace this number or transfer an existing provider."
                    : "A number is already linked. New signups cannot replace it."
                : "Embedded Signup is not enabled for this workspace. Request setup for a new number. Your existing provider stays unchanged."}
            </p>
          </div>
        )}
        <h2 className="text-lg font-semibold">How this workspace works</h2>
        <ol className="list-decimal space-y-3 pl-5 text-slate-300">
          <li>
            Only this workspace’s registered WhatsApp account and number can
            deliver messages here.
          </li>
          <li>
            Review templates in WhatsApp Manager. The owner can sync approved
            messages and choose one on an eligible buyer record.
          </li>
          <li>
            Check WhatsApp consent before each send. Replies and STOP requests
            can still arrive while sending is paused.
          </li>
        </ol>
        <p className="text-sm text-amber-200">
          Keep credentials and verification codes out of setup requests. A setup
          request does not transfer a number or change your existing provider.
        </p>
      </section>
    </div>
  );
}
export default async function WorkspaceWhatsApp({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const { org, name, actor } = await owner();
  const params = await searchParams;
  const p = Object.fromEntries(
    Object.entries(params).filter(([, v]) => typeof v === "string"),
  ) as Query;
  const view = ["number", "templates"].includes(p.view ?? "")
    ? p.view
    : "inbox";
  const status = await channel(org).catch(() => null);
  const notice = notices.get(p.notice ?? "");
  return (
    <main className="mx-auto max-w-6xl space-y-5 text-slate-100">
      <Link href="/dashboard/channels" className={quiet}>
        ← Calls &amp; WhatsApp
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-emerald-300">{name}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            WhatsApp
          </h1>
        </div>
        {status && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              {status.account
                ? (status.account.sandbox ? "Test · " : "") +
                  phoneLabel(status.account.display_number)
                : "No number connected"}
            </span>
            <span className="rounded-full bg-slate-800 px-3 py-1.5">
              {status.active ? "Manual sending on" : "Sending paused"}
            </span>
          </div>
        )}
      </header>
      <nav
        aria-label="WhatsApp"
        className="flex flex-wrap gap-5 border-b border-slate-700"
      >
        {[
          ["inbox", "Inbox"],
          ["templates", "Templates"],
          ["number", "Number & access"],
        ].map(([key, label]) => (
          <Link
            key={key}
            aria-current={key === view ? "page" : undefined}
            href={waPage + "?view=" + key}
            className={
              "border-b-2 pb-3 text-sm font-medium " +
              (key === view
                ? "border-emerald-300 text-emerald-200"
                : "border-transparent text-slate-300 hover:text-white")
            }
          >
            {label}
          </Link>
        ))}
      </nav>
      {notice && (
        <p className="rounded-xl bg-slate-800 p-4" role="status">
          {notice}
        </p>
      )}
      {!status ? (
        fail
      ) : view === "templates" ? (
        <Templates org={org} p={p} status={status} />
      ) : view === "number" ? (
        <NumberSetup org={org} actor={actor} status={status} />
      ) : (
        <Inbox org={org} actor={actor} p={p} linked={status.paired} />
      )}
    </main>
  );
}
