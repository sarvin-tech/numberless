// Numberless: static checks for WhatsApp Cloud API code and payloads
// against the business-scoped user ID (BSUID) / username change.
// Pure functions, no dependencies. Runs in the browser and in Node.

export const SAMPLE_BSUID = "US.13491208655302741918";

const WEIGHTS = { critical: 30, high: 15, medium: 8, low: 3, info: 0 };

const DOC =
  "https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids";

function stripComments(line) {
  // Drop obvious line comments so "// TODO: use from" does not count.
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("--")) {
    return "";
  }
  return line;
}

const RULES = [
  {
    id: "from-only",
    severity: "critical",
    title: "Sender read from `from` only",
    why:
      "For a customer who uses a WhatsApp username, `messages[].from` is left out unless you have their number from the last 30 days or your contact book. Code that needs `from` drops or misroutes that message.",
    fix:
      "Read `from_user_id` (the BSUID, always present) as the customer key. Keep `from` as an optional extra.",
    when: (g) => !g.hasFromUserId,
    test: (line) => {
      if (/\b(Array|Buffer|Uint8Array|Object|Set|Map|Promise|Observable|Rx)\.from\b/.test(line)) return false;
      if (/^\s*from\s+[\w.]+\s+import\b/.test(line)) return false;
      if (/^\s*import\b/.test(line) || /\bfrom\s+["'][^"']+["']\s*;?\s*$/.test(line) && /\bimport\b|\}\s*from/.test(line)) return false;
      if (/\.from\b(?!\s*\()/.test(line)) return true;
      if (/\[\s*["']from["']\s*\]/.test(line)) return true;
      if (/\.get\(\s*["']from["']/.test(line)) return true;
      if (/->from\b/.test(line)) return true;
      if (/\{[^}]*\bfrom\b[^}]*\}\s*=(?!=)/.test(line)) return true;
      return false;
    },
  },
  {
    id: "wa-id-only",
    severity: "critical",
    title: "Customer identified by `wa_id` only",
    why:
      "`contacts[].wa_id` (the phone number) can be omitted for username users. `contacts[].user_id` is always there.",
    fix: "Key customers on `user_id` and store `wa_id` next to it when it arrives.",
    when: (g) => !g.hasUserId,
    test: (line) => /\bwa_?id\b|\bwaId\b/.test(line) && !/display_phone_number/.test(line),
  },
  {
    id: "recipient-id-only",
    severity: "high",
    title: "Delivery statuses matched on `recipient_id`",
    why:
      "In status webhooks `statuses[].recipient_id` is left out when you sent to a BSUID and Meta can't include the number. `recipient_user_id` is always set.",
    fix: "Match statuses on the message `id` and `recipient_user_id`; treat `recipient_id` as optional.",
    when: (g) => !g.hasRecipientUserId,
    test: (line) => /\brecipient_?id\b|\brecipientId\b/.test(line),
  },
  {
    id: "send-to-phone",
    severity: "high",
    title: "Replies are sent with `to` (phone) only",
    why:
      "If all you have is a BSUID, a `to` field has nothing to hold. Since July 2026 the send API takes `recipient` with a BSUID.",
    fix: "Send with `recipient: <BSUID>` when there is no phone number. If both are sent, `to` wins.",
    when: (g) => g.isSendCode && !g.hasRecipientField,
    test: (line) => /(^|[\s{,(])["']?to["']?\s*(:|=>)/.test(line),
  },
  {
    id: "lookup-by-phone",
    severity: "high",
    title: "Customer lookup by phone number",
    why:
      "A username customer with no phone in the payload is never found, so every message looks like a new stranger, or the lookup throws.",
    fix: "Look customers up by BSUID first, then by phone as a fallback.",
    when: (g) => !g.hasUserId,
    test: (line) =>
      /findBy_?(Phone|WaId|Msisdn)|find_by_phone|getUserByPhone|get_user_by_phone/i.test(line) ||
      /\bwhere\b[^\n]*\b(phone\w*|wa_id|msisdn)\b\s*(=|:)/i.test(line),
  },
  {
    id: "phone-format-check",
    severity: "medium",
    title: "Digits-only / phone-format check",
    why:
      "A BSUID looks like `US.13491208655302741918`: a country code, a period and up to 128 letters or digits. A phone regex or E.164 check rejects it.",
    fix: "Accept BSUIDs as their own type: /^[A-Z]{2}\\.[A-Za-z0-9]{1,128}$/ (parent BSUIDs add `.ENT.`).",
    when: () => true,
    test: (line) =>
      /isValidPhone|isPhone\w*\(|validatePhone|validate_phone|libphonenumber|parsePhoneNumber|phonenumbers\.parse|\bE\.?164\b/i.test(line) ||
      /\\d\{\d+,\s*\d+\}/.test(line) ||
      /\\d\+\$/.test(line),
  },
  {
    id: "phone-required-schema",
    severity: "medium",
    title: "Phone number is the required or unique key",
    why:
      "A contact you only know by username has no phone number, so a NOT NULL / PRIMARY KEY / UNIQUE phone column refuses to save them.",
    fix: "Make the BSUID the unique key and let the phone column be NULL.",
    when: () => true,
    test: (line) =>
      /\b(phone\w*|wa_id|msisdn)\b[^\n]*\b(PRIMARY\s+KEY|UNIQUE|NOT\s+NULL)\b/i.test(line) ||
      /\bunique\s*\(\s*["'`]?(phone\w*|wa_id|msisdn)/i.test(line) ||
      /\b(phone\w*|waId|wa_id)\s+String\s+@(id|unique)/.test(line) ||
      /\b(phone\w*|wa_id)\s*:\s*\{[^}]*\b(required|unique|primaryKey)\s*:\s*true/.test(line) ||
      /\b(phone\w*|wa_id)\b[^\n]*(primary_key\s*=\s*True|unique\s*=\s*True|nullable\s*=\s*False)/.test(line),
  },
  {
    id: "numeric-id",
    severity: "medium",
    title: "Sender ID stored or parsed as a number",
    why: "BSUIDs contain letters and a period, so integer columns and parseInt() break them.",
    fix: "Store sender IDs as text (VARCHAR(140) is enough for the 128-character BSUID plus prefix).",
    when: () => true,
    test: (line) =>
      /\b(parseInt|parseFloat|Number|BigInt|int|intval)\s*\(\s*[\w.$\[\]'"-]*(\bfrom\b|wa_id|waId|sender)/.test(line) ||
      /\b(wa_id|from_id|sender_id|phone\w*)\b\s+(BIGINT|INTEGER|INT|NUMERIC)\b/i.test(line),
  },
  {
    id: "empty-string-check",
    severity: "low",
    title: "Checks for an empty string",
    why: "Meta changed this: missing identifiers are now omitted, not sent as \"\".",
    fix: "Check for undefined / null / missing key instead of an empty string.",
    when: () => true,
    test: (line) => /\b(wa_id|from|recipient_id|waId)\b[\]'"]*\s*(===?|!==?|==)\s*(""|'')/.test(line),
  },
  {
    id: "auth-templates",
    severity: "info",
    title: "Authentication templates need the phone number",
    why: "One-tap, zero-tap and copy-code authentication templates can't be sent to a BSUID.",
    fix: "Keep asking for (and storing) the phone number where you send OTPs.",
    when: () => true,
    test: (line) => /\b(one_tap|zero_tap|copy_code|otp_type|ONE_TAP|ZERO_TAP|COPY_CODE)\b/.test(line),
  },
];

function globals(code) {
  const lower = code;
  return {
    hasFromUserId: /from_user_id|fromUserId/.test(lower),
    hasUserId: /\buser_id\b|['"]user_id['"]|\.user_id\b|\bbsuid\b/i.test(lower),
    hasRecipientUserId: /recipient_user_id|recipientUserId/.test(lower),
    hasRecipientField: /(^|[\s{,(])["']?recipient["']?\s*(:|=>)/m.test(lower),
    hasUsername: /\busername\b/.test(lower),
    isSendCode: /messaging_product|graph\.facebook\.com|\/messages\b/.test(lower),
    looksWhatsApp: /whatsapp|messaging_product|wa_id|waId|whatsapp_business_account|graph\.facebook\.com|from_user_id|\bwamid\b/i.test(lower),
  };
}

export function scanCode(code) {
  const text = String(code ?? "");
  const lines = text.split(/\r?\n/);
  const g = globals(text);
  const findings = [];
  for (const rule of RULES) {
    if (!rule.when(g)) continue;
    const hits = [];
    lines.forEach((raw, i) => {
      const line = stripComments(raw);
      if (line && rule.test(line)) hits.push({ line: i + 1, code: raw.trim().slice(0, 160) });
    });
    if (hits.length) {
      findings.push({
        id: rule.id,
        severity: rule.severity,
        title: rule.title,
        why: rule.why,
        fix: rule.fix,
        lines: hits,
      });
    }
  }
  if (g.looksWhatsApp && !g.hasUsername && text.trim()) {
    findings.push({
      id: "no-username",
      severity: "low",
      title: "Username is never read",
      why: "Username users send `contacts[].username`. Without it you can only greet them by profile name.",
      fix: "Store `username` when it arrives; it can change, the BSUID does not.",
      lines: [],
    });
  }
  const order = ["critical", "high", "medium", "low", "info"];
  findings.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));

  let score = 100;
  for (const f of findings) score -= WEIGHTS[f.severity];
  score = Math.max(0, score);

  const passes = [];
  if (g.hasFromUserId) passes.push("Reads `from_user_id` for incoming messages");
  if (g.hasUserId) passes.push("Uses `user_id` (BSUID) for contacts");
  if (g.hasRecipientUserId) passes.push("Reads `recipient_user_id` in statuses");
  if (g.hasRecipientField) passes.push("Can send with `recipient` (BSUID)");
  if (g.hasUsername) passes.push("Reads `username`");

  const empty = !text.trim();
  return {
    empty,
    looksWhatsApp: g.looksWhatsApp,
    score: empty ? null : score,
    verdict: empty ? null : verdictFor(score),
    findings,
    passes,
    lineCount: lines.length,
    docs: DOC,
  };
}

export function verdictFor(score) {
  if (score >= 90) return { key: "ready", label: "Ready", line: "Username customers get through. Nice." };
  if (score >= 60) return { key: "shaky", label: "Shaky", line: "Most messages work. Some username customers fall through the cracks." };
  return { key: "ghosts", label: "Ghosts username users", line: "A customer with a WhatsApp username messages you, and your bot never answers." };
}

// ---------- payloads ----------

function walk(obj, fn, path = []) {
  if (Array.isArray(obj)) obj.forEach((v, i) => walk(v, fn, path.concat(i)));
  else if (obj && typeof obj === "object") {
    fn(obj, path);
    for (const k of Object.keys(obj)) walk(obj[k], fn, path.concat(k));
  }
}

export function analyzePayload(input) {
  let data;
  try {
    data = typeof input === "string" ? JSON.parse(input) : input;
  } catch (e) {
    return { ok: false, error: "That isn't valid JSON: " + e.message };
  }
  if (!data || typeof data !== "object") return { ok: false, error: "Paste a JSON object." };

  const counts = { messages: 0, statuses: 0, contacts: 0 };
  const notes = [];
  const present = new Set();
  walk(data, (node, path) => {
    const parent = path[path.length - 2];
    if (parent === "messages") counts.messages++;
    if (parent === "statuses") counts.statuses++;
    if (parent === "contacts") counts.contacts++;
    for (const k of ["wa_id", "user_id", "parent_user_id", "username", "from", "from_user_id", "recipient_id", "recipient_user_id"]) {
      if (k in node && parent !== "metadata") present.add(k);
    }
  });
  if (!counts.messages && !counts.statuses && !counts.contacts) {
    return { ok: false, error: "No `messages`, `statuses` or `contacts` found. Paste a WhatsApp Cloud API webhook body." };
  }
  const preBsuid = (counts.messages && !present.has("from_user_id")) || (counts.contacts && !present.has("user_id"));
  if (preBsuid) notes.push("This payload has no BSUID fields, so it is an old sample. Real webhooks have carried `user_id` / `from_user_id` since April 2026. The converted copy below adds a sample BSUID.");
  if (present.has("username")) notes.push("This payload already comes from a username user.");
  if (present.has("from") || present.has("wa_id")) notes.push("Phone fields present. For a username customer with no recent chat and no contact-book entry they would be missing; see the copy below.");

  return {
    ok: true,
    counts,
    present: [...present],
    preBsuid,
    notes,
    usernameVersion: toUsernameUser(data),
  };
}

// Returns a deep copy shaped like a webhook from a customer who uses a
// username and whose phone number Meta cannot include.
export function toUsernameUser(data, username = "jane.doe") {
  const copy = JSON.parse(JSON.stringify(data));
  // One sample BSUID per phone number, so two customers never share an ID
  // and a contact, its messages and its statuses still match each other.
  const byPhone = new Map();
  const sampleFor = (phone) => {
    if (phone === undefined || phone === null || phone === "") return SAMPLE_BSUID;
    const key = String(phone);
    if (!byPhone.has(key)) {
      byPhone.set(key, byPhone.size === 0 ? SAMPLE_BSUID : sampleBsuidFromPhone(key));
    }
    return byPhone.get(key);
  };
  walk(copy, (node, path) => {
    const parent = path[path.length - 2];
    if (parent === "contacts") {
      const bsuid = node.user_id || sampleFor(node.wa_id);
      delete node.wa_id;
      node.user_id = bsuid;
      node.username = node.username || username;
    }
    if (parent === "messages" && ("from" in node || "id" in node)) {
      const bsuid = node.from_user_id || sampleFor(node.from);
      delete node.from;
      node.from_user_id = bsuid;
    }
    if (parent === "statuses") {
      const bsuid = node.recipient_user_id || sampleFor(node.recipient_id);
      if (node.recipient_type !== "group") delete node.recipient_id;
      node.recipient_user_id = bsuid;
    }
  });
  return copy;
}

// A stable, made-up BSUID for a phone number (FNV-1a, 20 digits, "US." prefix).
function sampleBsuidFromPhone(phone) {
  let h = 0xcbf29ce484222325n;
  for (const ch of phone) {
    h ^= BigInt(ch.charCodeAt(0));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return "US." + h.toString().padStart(20, "0");
}

export const BROKEN_EXAMPLE = `// Express webhook for a WhatsApp booking bot
app.post("/webhook", async (req, res) => {
  const value = req.body.entry[0].changes[0].value;
  const msg = value.messages?.[0];
  if (!msg) return res.sendStatus(200);

  const phone = msg.from;                       // customer key
  const name = value.contacts[0].profile.name;
  if (!/^\\d{8,15}$/.test(phone)) throw new Error("bad sender");

  let customer = await db.customers.findByPhone(phone);
  if (!customer) customer = await db.customers.create({ phone, name });

  await fetch(\`https://graph.facebook.com/v23.0/\${PHONE_ID}/messages\`, {
    method: "POST",
    headers: { Authorization: \`Bearer \${TOKEN}\`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "text",
      text: { body: \`Hi \${name}, pick a time for your visit.\` },
    }),
  });
  res.sendStatus(200);
});

await db.query("CREATE TABLE IF NOT EXISTS customers (phone VARCHAR(20) PRIMARY KEY, name TEXT)");
`;

export const SAMPLE_PAYLOAD = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "102290129340398",
      changes: [
        {
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550783881", phone_number_id: "106540352242922" },
            contacts: [{ profile: { name: "Sheena Nelson" }, wa_id: "16505551234" }],
            messages: [
              {
                from: "16505551234",
                id: "wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA=",
                timestamp: "1749416383",
                type: "text",
                text: { body: "Can I book for Friday?" },
              },
            ],
          },
          field: "messages",
        },
      ],
    },
  ],
};
