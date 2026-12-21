const LOG_LIMIT = 100;
const log = document.querySelector("#message-log");
const requestCount = document.querySelector("#request-count");
const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3,
});
let requestsSent = 0;

export function timestamp() {
  const now = new Date();
  const time = document.createElement("time");
  time.dateTime = now.toISOString();
  time.textContent = clock.format(now);
  return time;
}

// direction is "OUT" for a request this page sent and "IN" for a message it received.
export function recordMessage(direction, type, payload) {
  const entry = document.createElement("li");
  const title = document.createElement("strong");
  const badge = document.createElement("span");
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  const raw = document.createElement("pre");
  entry.dataset.direction = direction;
  badge.className = "direction";
  badge.textContent = direction;
  title.append(badge, ` ${type}`);
  summary.textContent = "Payload";
  raw.textContent = payload;
  details.append(summary, raw);
  entry.append(title, timestamp(), details);
  log.prepend(entry);
  if (log.childElementCount > LOG_LIMIT) log.lastElementChild.remove();
  if (direction === "OUT") requestCount.textContent = ++requestsSent;
}
