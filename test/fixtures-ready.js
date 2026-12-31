const value = req.body.entry[0].changes[0].value;
const msg = value.messages?.[0];
const contact = value.contacts?.[0] ?? {};
const key = msg.from_user_id;           // BSUID, always present
const phone = msg.from ?? null;          // optional now
const username = contact.username ?? null;
let c = await db.customers.findOne({ bsuid: contact.user_id });
await send({ messaging_product: "whatsapp", recipient: key, type: "text", text: { body: "Hi" } });
for (const s of value.statuses ?? []) track(s.id, s.recipient_user_id);
