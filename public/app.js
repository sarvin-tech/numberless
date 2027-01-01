import { scanCode, analyzePayload, BROKEN_EXAMPLE, SAMPLE_PAYLOAD } from "./scanner.js";

const $ = (id) => document.getElementById(id);
const OFFER_END = Date.parse("2027-01-07T23:59:59+03:00");
const offerOn = () => Date.now() <= OFFER_END;
const withOffer = (url) => (offerOn() ? `${url}?offer_code=NEWYEAR2027` : url);

const KITS = {
  booking: "https://sarvinbh.gumroad.com/l/whatsapp-booking-starter-kit",
  twofold: "https://sarvinbh.gumroad.com/l/twofold",
  bundle: "https://sarvinbh.gumroad.com/l/whatsapp-business-kits-bundle",
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
// `code` spans in rule text
function md(s) {
  return esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");
}

const FIX_PAGE = "https://asamentis.com/whatsapp-username-fix/";
const FIX_BUY = "https://sarvinbh.gumroad.com/l/whatsapp-username-fix";

function fixBlock() {
  return `
  <div class="kit fixit">
    <h3>Want this fixed for you?</h3>
    <p>Send me your webhook code and I fix every spot that depends on the phone number. Written fix plan $149, or the full fix with tests $390. Fixed price, in writing, no calls.</p>
    <div class="links">
      <a href="${FIX_PAGE}">Fixed-price fix →</a>
      <a class="alt" href="${FIX_BUY}">Order on Gumroad</a>
    </div>
  </div>`;
}

function kitBlock(ready) {
  const head = ready
    ? "Building another WhatsApp bot?"
    : "Rather start from a bot that already handles this?";
  return `
  <div class="kit">
    <h3>${head}</h3>
    <p>My WhatsApp booking bot and Twofold team-inbox kits read <code>from_user_id</code> when the phone number is missing and reply to a BSUID with <code>recipient</code>. Full TypeScript source, tests, and a chat simulator so you can try it without a Meta account.</p>
    <div class="links">
      <a href="${withOffer(KITS.booking)}">Booking bot kit</a>
      <a href="${withOffer(KITS.twofold)}">Twofold inbox kit</a>
      <a class="alt" href="${withOffer(KITS.bundle)}">Both kits, bundle</a>
    </div>
    <div class="promo ${offerOn() ? "on" : ""}">New year code <b>NEWYEAR2027</b>: 30% off, until 7 January (already applied on these links).</div>
  </div>`;
}

function renderScan(r) {
  const box = $("result");
  if (r.empty) {
    box.innerHTML = `<p class="small">Paste some code first, or try the broken example.</p>`;
    box.classList.add("show");
    return;
  }
  const v = r.verdict;
  const warn = r.looksWhatsApp
    ? ""
    : `<p class="small">This doesn't look like WhatsApp Cloud API code (no <code>wa_id</code>, <code>messaging_product</code> or webhook fields), so the score may not mean much.</p>`;
  const passes = r.passes.length
    ? `<ul class="passes">${r.passes.map((p) => `<li>✓ ${md(p)}</li>`).join("")}</ul>`
    : "";
  const findings = r.findings.length
    ? r.findings
        .map(
          (f) => `
    <div class="finding ${f.severity}">
      <h3><span class="sev">${f.severity}</span>${md(f.title)}</h3>
      <p>${md(f.why)}</p>
      <p class="fix"><b>Fix:</b> ${md(f.fix)}</p>
      ${f.lines.length ? `<ul class="lines">${f.lines.slice(0, 8).map((l) => `<li><i>line ${l.line}</i>${esc(l.code)}</li>`).join("")}${f.lines.length > 8 ? `<li><i>…</i>${f.lines.length - 8} more</li>` : ""}</ul>` : ""}
    </div>`
        )
        .join("")
    : `<p>No problems found by these rules.</p>`;
  box.innerHTML = `
    <div class="score v-${v.key}" style="--s:${r.score}">
      <div class="dial"><span><div>${r.score}<small>/ 100</small></div></span></div>
      <div class="verdict"><h2>${esc(v.label)}</h2><p>${esc(v.line)}</p>${passes}</div>
    </div>
    ${warn}
    ${findings}
    ${v.key === "ready" ? "" : fixBlock()}
    ${kitBlock(v.key === "ready")}`;
  box.classList.add("show");
}

function renderPayload(r) {
  const box = $("presult");
  if (!r.ok) {
    box.innerHTML = `<p style="color:var(--red)">${md(r.error)}</p>`;
    box.classList.add("show");
    return;
  }
  const out = JSON.stringify(r.usernameVersion, null, 2);
  box.innerHTML = `
    <p class="small">Found ${r.counts.messages} message(s), ${r.counts.statuses} status(es), ${r.counts.contacts} contact(s). Identifier fields seen: ${r.present.map((p) => `<code>${esc(p)}</code>`).join(", ") || "none"}.</p>
    ${r.notes.length ? `<ul class="notes">${r.notes.map((n) => `<li>${md(n)}</li>`).join("")}</ul>` : ""}
    <div class="row"><b>Same webhook from a username customer:</b><button class="btn ghost" id="copy">Copy JSON</button></div>
    <pre class="out" id="out">${esc(out)}</pre>
    <p class="small">Send this to your local endpoint. If your bot doesn't answer, it ghosts these customers.</p>
    ${fixBlock()}
    ${kitBlock(false)}`;
  box.classList.add("show");
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(out);
      $("copy").textContent = "Copied";
    } catch {
      $("copy").textContent = "Select the text to copy";
    }
  };
}

function select(tab) {
  const code = tab === "code";
  $("t-code").setAttribute("aria-selected", String(code));
  $("t-payload").setAttribute("aria-selected", String(!code));
  $("p-code").hidden = !code;
  $("p-payload").hidden = code;
}

$("t-code").onclick = () => select("code");
$("t-payload").onclick = () => select("payload");
$("scan").onclick = () => renderScan(scanCode($("code").value));
$("example").onclick = () => {
  $("code").value = BROKEN_EXAMPLE;
  renderScan(scanCode(BROKEN_EXAMPLE));
};
$("convert").onclick = () => renderPayload(analyzePayload($("payload").value));
$("samplePayload").onclick = () => {
  $("payload").value = JSON.stringify(SAMPLE_PAYLOAD, null, 2);
  renderPayload(analyzePayload($("payload").value));
};
$("code").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") $("scan").click();
});
if (location.hash === "#payload") select("payload");
if (location.hash === "#example") $("example").click();
