# Numberless

**Will your WhatsApp bot ghost customers who use a username?**

Live: https://numberless-check.vercel.app

WhatsApp usernames are rolling out. When a customer uses one, the WhatsApp Cloud API can leave `messages[].from` and `contacts[].wa_id` out of the webhook. Code written around the phone number then drops the message, saves nothing, or crashes.

Numberless is a free page that:

- **Scans your webhook code** (JS/TS, Python, PHP, Go, SQL) and points to the lines that rely on the phone number, with a fix for each.
- **Converts a webhook payload** into the same webhook as a username customer would send it (no `from`, no `wa_id`, BSUID only), so you can use it as a test fixture.

Everything runs in the browser. Nothing is uploaded.

![Numberless](public/og.png)

## What it checks

| Severity | Check |
| --- | --- |
| critical | Sender read from `from` with no `from_user_id` anywhere |
| critical | Customer identified by `wa_id` with no `user_id` anywhere |
| high | Statuses matched on `recipient_id` without `recipient_user_id` |
| high | Replies sent with `to` only, never with `recipient` |
| high | Customer lookup by phone number |
| medium | Phone-format regex / E.164 check on the sender |
| medium | Phone column that is NOT NULL, UNIQUE or PRIMARY KEY |
| medium | Sender ID parsed or stored as a number |
| low | Empty-string checks (missing fields are now omitted) |
| low | `username` never read |
| info | Authentication templates (one-tap, zero-tap, copy code) still need a phone number |

It is a pattern check, not a parser, so read each finding before changing code. The rules follow Meta's [business-scoped user IDs documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids).

## Use the rules in your own code

`public/scanner.js` is a plain ES module with no dependencies:

```js
import { scanCode, toUsernameUser } from "./public/scanner.js";

const report = scanCode(fs.readFileSync("src/webhook.ts", "utf8"));
console.log(report.score, report.verdict.label);
for (const f of report.findings) console.log(f.severity, f.title, f.lines.map((l) => l.line));

const fixture = toUsernameUser(JSON.parse(samplePayload)); // no from / wa_id, BSUID only
```

## Develop

```bash
npm test                     # Node 20+
npx serve public             # or any static server
```

## Need a bot that already handles this?

The [WhatsApp booking bot kit](https://sarvinbh.gumroad.com/l/whatsapp-booking-starter-kit) and [Twofold team inbox kit](https://sarvinbh.gumroad.com/l/twofold) read `from_user_id` when the phone number is missing and reply to a BSUID with `recipient`. More kits: [sarvinbehyad.com/kits](https://sarvinbehyad.com/kits/).

## License

MIT © Sarvin Behyad
