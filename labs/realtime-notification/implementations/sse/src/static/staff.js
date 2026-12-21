import {request} from "./api.js";

const form = document.querySelector("#new-order");
const formError = document.querySelector("#form-error");
const boardError = document.querySelector("#board-error");
const empty = document.querySelector("#empty");
const orders = document.querySelector("#orders");
const template = document.querySelector("#order-template");
const actions = {Received: "Start preparing", Preparing: "Mark ready"};

function showError(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

function renderOrder(order) {
  const card = template.content.firstElementChild.cloneNode(true);
  card.id = `order-${order.id}`;
  card.querySelector(".order-number").textContent = `Order #${order.number}`;
  card.querySelector(".drink").textContent = order.drink;
  card.querySelector(".customer").textContent = order.customer;
  const status = card.querySelector(".status-chip");
  status.textContent = order.status;
  status.dataset.status = order.status;
  const tracking = card.querySelector(".tracking");
  tracking.href = `/orders/${order.id}`;
  const advance = card.querySelector(".advance");
  advance.hidden = !actions[order.status];
  advance.textContent = actions[order.status] ?? "";
  advance.addEventListener("click", async () => {
    advance.disabled = true;
    showError(boardError, "");
    try {
      const updated = await request(`/api/orders/${order.id}/advance`, {version: order.version});
      const replacement = renderOrder(updated);
      card.replaceWith(replacement);
      replacement.querySelector(updated.status === "Ready" ? ".tracking" : ".advance").focus();
    } catch (error) {
      if (await loadBoard()) showError(boardError, error.message);
    } finally {
      advance.disabled = false;
    }
  });
  return card;
}

function updateCount() {
  const count = orders.childElementCount;
  document.querySelector("#order-count").textContent = `${count} ${count === 1 ? "order" : "orders"}`;
  empty.textContent = "No orders yet. Create an order to get started.";
  empty.hidden = count > 0;
}

async function loadBoard() {
  try {
    const data = await request("/api/orders");
    orders.replaceChildren(...data.map(renderOrder));
    updateCount();
    return true;
  } catch (error) {
    empty.hidden = true;
    showError(boardError, `Could not load orders. ${error.message}`);
    return false;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = form.querySelector("button");
  submit.disabled = true;
  showError(formError, "");
  try {
    const order = await request("/api/orders", Object.fromEntries(new FormData(form)));
    orders.prepend(renderOrder(order));
    updateCount();
    form.reset();
    form.elements.customer.focus();
  } catch (error) {
    showError(formError, error.message);
  } finally {
    submit.disabled = false;
  }
});
form.querySelector("button").disabled = true;
await loadBoard();
form.querySelector("button").disabled = false;
