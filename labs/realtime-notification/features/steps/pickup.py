import time

from behave import given, then, when
from behave.runner import Context
from playwright.sync_api import expect

from acceptance.browser import APP_URL, create_order, track_in_new_tab, tracking_path

OBSERVE_STATUS = """
() => {
  const status = document.querySelector('#status');
  const read = () => ({text: status.textContent, at: Date.now()});
  window.statusChanges = [read()];
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        window.statusChanges.push({text: node.textContent, at: Date.now()});
      }
    }
  }).observe(status, {childList: true});
}
"""


@given("customers are viewing orders 101 and 102 in separate browsers")
def separate_customers(context: Context) -> None:
    context.staff = context.browser.new_page()
    context.staff.goto(APP_URL)
    first = create_order(context.staff, "Avery", "Flat white")
    second = create_order(context.staff, "Jordan", "Iced latte")
    popup = track_in_new_tab(context.staff, first)
    expect(popup.locator("#status")).to_have_text("Received")
    popup.close()

    context.first_ticket = first
    context.second_ticket = second
    context.first = context.browser.new_context().new_page()
    context.second = context.browser.new_context(
        viewport={"width": 375, "height": 760}, is_mobile=True, has_touch=True,
    ).new_page()
    context.first.goto(APP_URL + tracking_path(first))
    context.second.goto(APP_URL + tracking_path(second))
    expect(context.first.get_by_role("heading", name="Flat white")).to_be_visible()
    expect(context.second.get_by_role("heading", name="Iced latte")).to_be_visible()
    assert context.second.evaluate("document.documentElement.scrollWidth === innerWidth")


@given("both orders are being prepared")
def prepare_orders(context: Context) -> None:
    for ticket, page in ((context.first_ticket, context.first), (context.second_ticket, context.second)):
        ticket.get_by_role("button", name="Start preparing").click()
        expect(page.locator("#status")).to_have_text("Preparing")
        page.evaluate(OBSERVE_STATUS)


@when("the barista marks order 101 as ready")
def mark_ready(context: Context) -> None:
    with context.staff.expect_response(
        lambda response: response.url.endswith("/advance") and response.request.method == "POST"
    ) as advance:
        context.first_ticket.get_by_role("button", name="Mark ready").click()
    response = advance.value
    assert response.ok, response.status
    response.json()
    timing = response.request.timing
    assert timing["responseEnd"] >= 0, timing
    context.confirmed_ms = timing["startTime"] + timing["responseEnd"]


@then('within 5 seconds customer 101 sees "Ready" without refreshing')
def first_customer_ready(context: Context) -> None:
    expect(context.first.locator("#status")).to_have_text("Ready", timeout=5000)
    changes = context.first.evaluate("window.statusChanges")
    assert [change["text"] for change in changes] == ["Preparing", "Ready"], changes
    elapsed = changes[-1]["at"] - context.confirmed_ms
    assert elapsed <= 5000, f"Ready arrived {elapsed:.1f} ms after staff confirmation"
    print(f"Ready DOM update relative to observed staff confirmation: {elapsed:+.1f} ms")


@then('customer 102 sees "Preparing" throughout those 5 seconds')
def second_customer_unaffected(context: Context) -> None:
    remaining_ms = context.confirmed_ms + 5000 - time.time_ns() / 1_000_000
    if remaining_ms > 0:
        time.sleep(remaining_ms / 1000)
    expect(context.second.locator("#status")).to_have_text("Preparing")
    changes = context.second.evaluate("window.statusChanges")
    assert [change["text"] for change in changes] == ["Preparing"], changes
    print("Second customer stayed Preparing throughout the full 5-second window.")
