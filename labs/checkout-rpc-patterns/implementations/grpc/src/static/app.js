"use strict";

const byId = (id) => document.getElementById(id);
const configs = {
  GetProduct: ["Look up a product", "Send a barcode and receive one product or an error.", "Look up product"],
  GetDeliveryQuotes: ["Get delivery quotes", "Request quotes for two oat milks. Each carrier replies independently.", "Request quotes"],
  CalculateBasket: ["Calculate a basket", "Send scans one at a time. The summary arrives after Finish sending.", "Start basket"],
  LiveCheckout: ["Open a live cart", "Send scans or removals as totals arrive. Oat milk triggers a delayed promotion.", "Start live cart"],
};
const money = (cents) => new Intl.NumberFormat("en-AU", {
  style: "currency", currency: "AUD", currencyDisplay: "narrowSymbol",
}).format(Number(cents) / 100);
const sessionInUse = 4009;

function createSession() {
  const id = Array.from(
    crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  sessionStorage.checkoutSession = id;
  return id;
}

let session = sessionStorage.checkoutSession || createSession();
let socket;
let ready = false;
let pending = false;
let events = [];
let selected = null;

function node(tag, content, className) {
  const el = document.createElement(tag);
  el.textContent = content;
  if (className) el.className = className;
  return el;
}

function method() {
  return document.querySelector("input[name=mode]:checked").value;
}

function terminal(event) {
  return event.kind === "status" || event.kind === "interrupted";
}

function displayError(message = "") {
  byId("error").textContent = message;
  byId("error").hidden = !message;
}

function send(command, fields = {}) {
  if (!ready) return;
  displayError();
  if (["start", "reset"].includes(command)) pending = true;
  socket.send(JSON.stringify({command, ...fields}));
  controls();
}

function controls() {
  const latest = events.at(-1);
  const call = latest ? events.filter((event) => event.rpc === latest.rpc) : [];
  const active = latest && !call.some(terminal);
  const open = active && !call.some((event) => event.kind === "half_close"
    || event.label === "Finish requested" || event.label?.startsWith("Cancel requested"));
  const streaming = ["CalculateBasket", "LiveCheckout"].includes(method());
  const quote = method() === "GetDeliveryQuotes";
  const [name, instructions, start] = configs[method()];
  byId("operation-name").textContent = name;
  byId("instructions").textContent = instructions;
  byId("start").textContent = start;
  byId("modes").disabled = Boolean(active || pending);
  byId("start").disabled = !ready || pending || Boolean(active);
  byId("deadline").disabled = Boolean(active || pending);
  byId("cancel").disabled = !ready || pending || !active
    || call.some((event) => event.label?.startsWith("Cancel requested"));
  byId("reset").disabled = !ready || pending || !events.length;
  byId("barcode-field").hidden = quote;
  byId("products").hidden = quote;
  for (const id of ["scan", "remove", "finish"]) {
    byId(id).hidden = !streaming || (id === "remove" && method() !== "LiveCheckout");
    byId(id).disabled = !ready || pending || !open;
  }
}

function showResult() {
  const latest = events.findLast((event) => event.method === method());
  const result = byId("result");
  result.replaceChildren();
  if (!latest) {
    result.textContent = "Choose an interaction to begin.";
    return;
  }
  const call = events.filter((event) => event.rpc === latest.rpc);
  const responses = call.filter((event) => event.direction === "receive");
  const last = responses.at(-1);
  if (latest.kind === "status" && latest.code !== "OK") {
    result.append(node("strong", latest.code), latest.details || "The call ended.");
  } else if (latest.kind === "interrupted") {
    result.textContent = latest.label;
  } else if (method() === "GetDeliveryQuotes") {
    result.append(node("strong", responses.length ? "Carrier quotes" : "Waiting for the first carrier"));
    for (const {payload} of responses) {
      const days = payload.delivery_days;
      result.append(node("div", `${payload.carrier} · ${money(payload.price_cents)} · ${days} ${days === 1 ? "day" : "days"}`));
    }
  } else if (last?.type === "Product") {
    result.append(node("strong", last.payload.name), money(last.payload.unit_cents));
  } else if (last) {
    const basket = last.payload.basket || last.payload;
    result.append(node("strong", `Total ${money(basket.total_cents)} · ${basket.items} ${basket.items === 1 ? "item" : "items"}`),
      `Subtotal ${money(basket.subtotal_cents)} · Discount ${money(basket.discount_cents)}`);
    if (last.payload.reason) result.append(node("div", last.payload.reason));
  } else {
    result.textContent = method() === "CalculateBasket"
      ? "Collecting scans. Finish sending to receive the basket summary."
      : "Waiting for a response.";
  }
}

function eventLabel(event) {
  if (event.kind === "start") return `Start ${event.method} · ${event.deadline_s}s deadline`;
  if (event.kind === "status") return `Final status · ${event.code}`;
  if (event.kind === "protobuf") return event.type;
  return event.label;
}

function showDetails(event) {
  selected = event;
  const heading = node("h3", eventLabel(event));
  const date = new Date(event.time * 1000).toISOString();
  const metadata = node("p", `${event.rpc} · #${event.sequence} · ${event.method} · ${event.mode} · ${date}`, "detail-meta");
  const detail = byId("detail");
  detail.replaceChildren(heading, metadata);
  if (event.payload) {
    detail.append(node("p", `${event.bytes} serialized protobuf payload bytes`, "detail-meta"),
      node("pre", JSON.stringify(event.payload, null, 2)));
  }
  if (event.details) detail.append(node("p", event.details, "detail-meta"));
  for (const row of byId("trace").querySelectorAll("button")) {
    row.setAttribute("aria-pressed", String(row.dataset.key === eventKey(event)));
  }
  showSummary();
}

function showSummary() {
  const current = selected || events.at(-1);
  const call = current ? events.filter((event) => event.rpc === current.rpc) : [];
  const final = call.find(terminal);
  const first = call.find((event) => event.first_response);
  byId("status").textContent = final?.code || (final ? "Interrupted" : current ? "Active" : "Idle");
  byId("first").textContent = first ? `${first.at_ms} ms` : "N/A";
  byId("elapsed").textContent = final?.at_ms === undefined ? "N/A" : `${final.at_ms} ms`;
}

function eventKey(event) {
  return `${event.rpc}/${event.sequence}`;
}

function traceRow(event) {
  const direction = event.direction === "send" ? "→ Send"
    : event.direction === "receive" ? "← Receive" : event.kind === "action" ? "Shopper" : "Call";
  const row = node("button", "", "event");
  row.type = "button";
  row.dataset.key = eventKey(event);
  row.dataset.kind = event.kind;
  if (event.direction) row.dataset.direction = event.direction;
  row.setAttribute("aria-pressed", "false");
  row.append(node("span", event.at_ms === undefined ? "" : `${event.at_ms} ms`, "timing"),
    node("span", direction, "direction"), node("span", eventLabel(event), "label"),
    node("span", event.bytes === undefined ? "" : `${event.bytes} B`, "bytes"));
  row.addEventListener("click", () => showDetails(event));
  return row;
}

function updateTrace(history) {
  const trace = byId("trace");
  if (history) {
    events = history;
    const latest = events.at(-1);
    if (latest) document.querySelector(`input[value="${latest.method}"]`).checked = true;
    trace.replaceChildren(...events.map(traceRow));
  } else {
    trace.querySelector(".empty")?.remove();
    trace.append(traceRow(events.at(-1)));
  }
  const latest = events.at(-1);
  if (history || (selected && latest.sequence === 1 && latest.rpc !== selected.rpc)) {
    selected = null;
    trace.querySelector("[aria-pressed=true]")?.setAttribute("aria-pressed", "false");
    byId("detail").replaceChildren(node("h3", "Event details"),
      node("p", "Protobuf messages show decoded fields and serialized payload bytes.", "empty"));
  }
  if (!latest) {
    trace.replaceChildren(node("p", "Start a checkout interaction to see its events here.", "empty"));
  }
  if (!selected) trace.scrollTop = trace.scrollHeight;
  showSummary();
  showResult();
  controls();
}

function connect() {
  socket = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/bridge?session=${session}`);
  socket.addEventListener("message", ({data}) => {
    const {history, event, error} = JSON.parse(data);
    if (history) {
      ready = true;
      pending = false;
      byId("bridge").textContent = "Browser bridge connected";
      byId("bridge").dataset.connected = "true";
      updateTrace(history);
    } else if (event) {
      if (event.kind === "start") pending = false;
      events.push(event);
      updateTrace();
    } else if (error) {
      pending = false;
      displayError(error);
      controls();
    }
  });
  socket.addEventListener("close", ({code}) => {
    ready = false;
    pending = false;
    byId("bridge").textContent = "Browser bridge reconnecting";
    byId("bridge").dataset.connected = "false";
    controls();
    if (code === sessionInUse) {
      session = createSession();
      connect();
    } else {
      setTimeout(connect, 750);
    }
  });
}

byId("modes").addEventListener("change", () => {
  displayError();
  controls();
  showResult();
});
byId("start").addEventListener("click", () => send("start", {
  method: method(), deadline: Number(byId("deadline").value), barcode: byId("barcode").value,
}));
byId("scan").addEventListener("click", () => send("send", {operation: "SCAN", barcode: byId("barcode").value}));
byId("remove").addEventListener("click", () => send("send", {operation: "REMOVE", barcode: byId("barcode").value}));
byId("finish").addEventListener("click", () => send("finish"));
byId("cancel").addEventListener("click", () => send("cancel"));
byId("reset").addEventListener("click", () => send("reset"));

fetch("/catalog").then((response) => response.json()).then((products) => {
  for (const product of products) {
    const option = node("button", product.name);
    option.type = "button";
    option.append(node("small", `${product.barcode} · ${money(product.cents)}`));
    option.addEventListener("click", () => { byId("barcode").value = product.barcode; });
    byId("products").append(option);
  }
}).catch(() => displayError("The example catalog is unavailable. Reload to retry."));
connect();
