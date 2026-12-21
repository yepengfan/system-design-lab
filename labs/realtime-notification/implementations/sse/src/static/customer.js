import {request} from "./api.js";

const orderPath = `/api${location.pathname}`;
const streamPath = `${orderPath}/events`;
const message = document.querySelector("#load-message");
const status = document.querySelector("#status");
const connection = document.querySelector("#connection");
const events = document.querySelector("#event-log");
const connections = document.querySelector("#connection-log");
const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3,
});

function timestamp() {
  const now = new Date();
  const time = document.createElement("time");
  time.dateTime = now.toISOString();
  time.textContent = clock.format(now);
  return time;
}

function recordEvent(event) {
  const entry = document.createElement("li");
  const title = document.createElement("strong");
  const payload = document.createElement("details");
  const summary = document.createElement("summary");
  const raw = document.createElement("pre");
  title.textContent = `#${event.lastEventId} · ${event.type}`;
  summary.textContent = "Payload";
  raw.textContent = event.data;
  payload.append(summary, raw);
  entry.append(title, timestamp(), payload);
  events.append(entry);
}
const descriptions = {
  Received: "Your order is in the queue.",
  Preparing: "Your barista is making your drink.",
  Ready: "Come to the pickup counter for your drink.",
};

function setConnection(state, label) {
  connection.dataset.state = state;
  connection.textContent = label;
  const entry = document.createElement("li");
  entry.append(label, timestamp());
  connections.append(entry);
  if (connections.childElementCount > 10) connections.firstElementChild.remove();
}

function displayStatus(value) {
  status.textContent = value;
  status.parentElement.dataset.status = value;
  document.querySelector("#status-detail").textContent = descriptions[value];
  const current = Object.keys(descriptions).indexOf(value);
  document.querySelectorAll(".progress li").forEach((step, index) => {
    step.classList.toggle("complete", index < current);
    if (index === current) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
}

async function trackOrder() {
  const order = await request(orderPath);
  document.querySelector("#order-number").textContent = `Order #${order.number}`;
  document.querySelector("#drink").textContent = order.drink;
  document.querySelector("#customer").textContent = `For ${order.customer}`;
  document.querySelector("#wire").href = streamPath;
  document.querySelector("#pickup-card").hidden = false;
  message.hidden = true;

  setConnection("connecting", "Connecting");
  const source = new EventSource(streamPath);
  source.addEventListener("open", () => setConnection("live", "Live updates"));
  source.addEventListener("error", () => {
    if (source.readyState === EventSource.CONNECTING) {
      setConnection("connecting", "Reconnecting");
    } else {
      setConnection("closed", "Updates unavailable");
    }
  });
  source.addEventListener("status", (event) => {
    const {status: value} = JSON.parse(event.data);
    displayStatus(value);
    recordEvent(event);
  });
}

trackOrder().catch((error) => {
  message.className = "error";
  message.textContent = error.message;
});
