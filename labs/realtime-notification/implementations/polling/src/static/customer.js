import {request} from "./api.js";
import {recordMessage} from "./inspector.js";
import {displayStatus, showOrder} from "./tracking.js";

const POLL_INTERVAL_MS = 2000;
const orderPath = `/api${location.pathname}`;
const message = document.querySelector("#load-message");
const connection = document.querySelector("#connection");
let pollNumber = 0;
let shownStatus;

function setConnection(state, label) {
  if (connection.textContent === label) return;
  connection.dataset.state = state;
  connection.textContent = label;
}

async function poll() {
  const number = ++pollNumber;
  recordMessage("OUT", `#${number} · GET order`, `GET ${orderPath}`);
  try {
    const order = await request(orderPath);
    const changed = order.status !== shownStatus;
    if (changed) {
      showOrder(order);
      displayStatus(order.status);
      shownStatus = order.status;
    }
    setConnection("live", `Polling every ${POLL_INTERVAL_MS / 1000} seconds`);
    recordMessage("IN", `#${number} · ${order.status} · ${changed ? "new" : "unchanged"}`, JSON.stringify(order));
  } catch (error) {
    message.className = "error";
    message.textContent = error.message;
    setConnection("connecting", "Poll failed, retrying");
    recordMessage("IN", `#${number} · failed`, error.message);
  }
  setTimeout(poll, POLL_INTERVAL_MS);
}

poll();
