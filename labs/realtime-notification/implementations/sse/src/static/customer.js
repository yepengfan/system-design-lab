import {request} from "./api.js";
import {recordMessage, timestamp} from "./inspector.js";
import {displayStatus, showOrder} from "./tracking.js";

const orderPath = `/api${location.pathname}`;
const streamPath = `${orderPath}/events`;
const message = document.querySelector("#load-message");
const connection = document.querySelector("#connection");
const connections = document.querySelector("#connection-log");

function setConnection(state, label) {
  connection.dataset.state = state;
  connection.textContent = label;
  const entry = document.createElement("li");
  entry.append(label, timestamp());
  connections.append(entry);
  if (connections.childElementCount > 10) connections.firstElementChild.remove();
}

async function trackOrder() {
  recordMessage("OUT", "GET order", `GET ${orderPath}`);
  const order = await request(orderPath);
  recordMessage("IN", "Order", JSON.stringify(order));
  showOrder(order);
  document.querySelector("#wire").href = streamPath;

  setConnection("connecting", "Connecting");
  recordMessage("OUT", "GET event stream", `GET ${streamPath}`);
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
    recordMessage("IN", `#${event.lastEventId} · ${event.type}`, event.data);
  });
}

trackOrder().catch((error) => {
  message.className = "error";
  message.textContent = error.message;
});
