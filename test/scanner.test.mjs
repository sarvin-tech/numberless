import test from "node:test";
import assert from "node:assert/strict";
import {
  scanCode,
  analyzePayload,
  toUsernameUser,
  verdictFor,
  BROKEN_EXAMPLE,
  SAMPLE_PAYLOAD,
  SAMPLE_BSUID,
} from "../public/scanner.js";

const ids = (r) => r.findings.map((f) => f.id);

test("broken example is flagged as ghosting username users", () => {
  const r = scanCode(BROKEN_EXAMPLE);
  assert.equal(r.verdict.key, "ghosts");
  for (const id of ["from-only", "send-to-phone", "lookup-by-phone", "phone-format-check", "phone-required-schema"]) {
    assert.ok(ids(r).includes(id), `missing ${id}`);
  }
  const from = r.findings.find((f) => f.id === "from-only");
  assert.deepEqual(from.lines.map((l) => l.line), [7]);
});

test("BSUID-aware handler scores as ready", () => {
  const code = `
const value = req.body.entry[0].changes[0].value;
const msg = value.messages?.[0];
const contact = value.contacts?.[0] ?? {};
const key = msg.from_user_id;           // BSUID, always present
const phone = msg.from ?? null;          // optional
const username = contact.username ?? null;
let c = await db.customers.findOne({ bsuid: contact.user_id });
await send({ messaging_product: "whatsapp", recipient: key, type: "text", text: { body: "Hi" } });
for (const s of value.statuses ?? []) track(s.id, s.recipient_user_id);
`;
  const r = scanCode(code);
  assert.equal(r.verdict.key, "ready", JSON.stringify(r.findings, null, 1));
  assert.ok(r.passes.length >= 4);
});

test("Array.from, Buffer.from and imports are not sender reads", () => {
  const code = `import { x } from "y";
from flask import Flask
const a = Array.from(list);
const b = Buffer.from(raw, "utf8");
// msg.from in a comment`;
  const r = scanCode(code);
  assert.ok(!ids(r).includes("from-only"));
});

test("python dict access to from and wa_id is caught", () => {
  const code = `msg = value["messages"][0]
sender = msg["from"]
wa = value["contacts"][0]["wa_id"]
phone = msg.get('from')`;
  const r = scanCode(code);
  const from = r.findings.find((f) => f.id === "from-only");
  assert.deepEqual(from.lines.map((l) => l.line), [2, 4]);
  assert.ok(ids(r).includes("wa-id-only"));
});

test("php arrow access is caught", () => {
  const r = scanCode(`$sender = $message->from;\n$name = $data['contacts'][0]['wa_id'];`);
  assert.ok(ids(r).includes("from-only"));
  assert.ok(ids(r).includes("wa-id-only"));
});

test("statuses keyed on recipient_id are flagged, recipient_user_id clears it", () => {
  assert.ok(ids(scanCode(`markDelivered(status.recipient_id, status.id)`)).includes("recipient-id-only"));
  assert.ok(!ids(scanCode(`markDelivered(status.recipient_user_id ?? status.recipient_id)`)).includes("recipient-id-only"));
});

test("schema rules: SQL, Prisma, Mongoose, SQLAlchemy", () => {
  for (const line of [
    "phone VARCHAR(20) PRIMARY KEY,",
    "  wa_id TEXT NOT NULL UNIQUE,",
    "  phone String @unique",
    "phone: { type: String, required: true },",
    "phone = Column(String, unique=True)",
  ]) {
    assert.ok(ids(scanCode(line)).includes("phone-required-schema"), line);
  }
});

test("numeric ids are flagged", () => {
  assert.ok(ids(scanCode("const id = parseInt(msg.from, 10)")).includes("numeric-id"));
  assert.ok(ids(scanCode("wa_id BIGINT NOT NULL")).includes("numeric-id"));
});

test("empty-string checks and auth templates", () => {
  assert.ok(ids(scanCode(`if (contact.wa_id === "") skip()`)).includes("empty-string-check"));
  const r = scanCode(`components: [{ type: "buttons", buttons: [{ otp_type: "ONE_TAP" }] }]`);
  const f = r.findings.find((x) => x.id === "auth-templates");
  assert.equal(f.severity, "info");
});

test("empty input gives no score", () => {
  const r = scanCode("   ");
  assert.equal(r.empty, true);
  assert.equal(r.score, null);
  assert.equal(r.findings.length, 0);
});

test("score never drops below zero and verdict bands", () => {
  const big = Array(20).fill(BROKEN_EXAMPLE).join("\n") + "\nwa_id\nrecipient_id\nparseInt(msg.from)";
  assert.ok(scanCode(big).score >= 0);
  assert.equal(verdictFor(95).key, "ready");
  assert.equal(verdictFor(70).key, "shaky");
  assert.equal(verdictFor(10).key, "ghosts");
});

test("payload analysis: old sample is detected and converted", () => {
  const r = analyzePayload(JSON.stringify(SAMPLE_PAYLOAD));
  assert.equal(r.ok, true);
  assert.equal(r.preBsuid, true);
  const v = r.usernameVersion.entry[0].changes[0].value;
  assert.equal(v.contacts[0].wa_id, undefined);
  assert.equal(v.contacts[0].user_id, SAMPLE_BSUID);
  assert.equal(v.contacts[0].username, "jane.doe");
  assert.equal(v.messages[0].from, undefined);
  assert.equal(v.messages[0].from_user_id, SAMPLE_BSUID);
  assert.equal(v.metadata.display_phone_number, "15550783881", "business metadata untouched");
  // original not mutated
  assert.equal(SAMPLE_PAYLOAD.entry[0].changes[0].value.messages[0].from, "16505551234");
});

test("payload conversion keeps real BSUIDs and group recipient ids", () => {
  const status = {
    entry: [{ changes: [{ value: {
      statuses: [
        { id: "wamid.1", status: "delivered", recipient_id: "16505551234", recipient_user_id: "TR.abc123" },
        { id: "wamid.2", status: "read", recipient_id: "120363000000000000@g.us", recipient_type: "group" },
      ],
    } }] }],
  };
  const out = toUsernameUser(status);
  const [a, b] = out.entry[0].changes[0].value.statuses;
  assert.equal(a.recipient_id, undefined);
  assert.equal(a.recipient_user_id, "TR.abc123");
  assert.equal(b.recipient_id, "120363000000000000@g.us");
});

test("payload errors are friendly", () => {
  assert.equal(analyzePayload("{nope").ok, false);
  assert.match(analyzePayload("{\"a\":1}").error, /No `messages`/);
});

test("payload conversion gives each phone number its own sample BSUID", () => {
  const two = {
    entry: [{ changes: [{ value: {
      contacts: [
        { profile: { name: "A" }, wa_id: "16505551234" },
        { profile: { name: "B" }, wa_id: "16505559876" },
      ],
      messages: [
        { from: "16505559876", id: "wamid.2", type: "text", text: { body: "hi" } },
        { from: "16505551234", id: "wamid.1", type: "text", text: { body: "hello" } },
      ],
      statuses: [{ id: "wamid.9", status: "delivered", recipient_id: "16505559876" }],
    } }] }],
  };
  const v = toUsernameUser(two).entry[0].changes[0].value;
  const [a, b] = v.contacts.map((c) => c.user_id);
  assert.notEqual(a, b, "two customers must not share a BSUID");
  assert.equal(a, SAMPLE_BSUID);
  assert.match(b, /^[A-Z]{2}\.[A-Za-z0-9]{1,128}$/);
  assert.equal(v.messages[0].from_user_id, b, "message matches its contact");
  assert.equal(v.messages[1].from_user_id, a);
  assert.equal(v.statuses[0].recipient_user_id, b, "status matches its contact");
  assert.deepEqual(toUsernameUser(two), toUsernameUser(two), "stable across runs");
});
