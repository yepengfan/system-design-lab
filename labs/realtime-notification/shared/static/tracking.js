const status = document.querySelector("#status");
const descriptions = {
  Received: "Your order is in the queue.",
  Preparing: "Your barista is making your drink.",
  Ready: "Come to the pickup counter for your drink.",
};

export function displayStatus(value) {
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

export function showOrder(order) {
  document.querySelector("#order-number").textContent = `Order #${order.number}`;
  document.querySelector("#drink").textContent = order.drink;
  document.querySelector("#customer").textContent = `For ${order.customer}`;
  document.querySelector("#pickup-card").hidden = false;
  document.querySelector("#load-message").hidden = true;
}
