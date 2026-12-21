"""Check the Polling Pattern Contract in Chromium with a controlled page clock."""

from behave import given, then, when
from behave.runner import Context
from playwright.sync_api import Page, Request, Response, expect

from acceptance.browser import APP_URL, create_order, tracking_path

INTERVAL_MS = 2000


def run_one_interval(context: Context) -> Response:
    """Advance the page clock and expect exactly one request, at the end of the interval."""
    page: Page = context.customer
    before = len(context.requests)
    page.clock.run_for(INTERVAL_MS - 1)
    assert len(context.requests) == before, "The client asked before the interval ended"
    with page.expect_response(lambda response: response.url == context.order_url) as polled:
        page.clock.run_for(1)
    expect(page.locator('#message-log > [data-direction="IN"]')).to_have_count(before + 1)
    assert len(context.requests) == before + 1, context.requests
    return polled.value


@given("a client requests the current state at a set interval")
def start_polling(context: Context) -> None:
    staff = context.browser.new_page()
    staff.goto(APP_URL)
    context.ticket = create_order(staff, "Sam", "Cappuccino")
    path = tracking_path(context.ticket)
    context.order_url = f"{APP_URL}/api{path}"
    context.requests = []
    context.finished = []
    context.websockets = []

    def is_page_traffic(request: Request) -> bool:
        return request.resource_type in {"fetch", "xhr", "eventsource"}

    page = context.customer = context.browser.new_page()
    page.on("request", lambda request: is_page_traffic(request) and context.requests.append(request.url))
    page.on("requestfinished", lambda request: is_page_traffic(request) and context.finished.append(request.url))
    page.on("websocket", lambda websocket: context.websockets.append(websocket.url))
    page.clock.install(time=0)
    page.clock.pause_at(1000)
    page.goto(APP_URL + path)
    expect(page.locator("#status")).to_have_text("Received")
    for _ in range(2):
        assert run_one_interval(context).json()["status"] == "Received"
    assert context.requests == [context.order_url] * 3, context.requests


@when("the state changes on the server between two requests")
def change_state(context: Context) -> None:
    context.ticket.get_by_role("button", name="Start preparing").click()
    expect(context.ticket.locator(".status-chip")).to_have_text("Preparing")


@then("the server sends nothing until the client asks again")
def no_delivery_without_request(context: Context) -> None:
    # The page clock is paused, so the client cannot ask. Wait longer than one real interval.
    context.customer.wait_for_timeout(INTERVAL_MS + 1000)
    expect(context.customer.locator("#status")).to_have_text("Received")
    assert context.requests == [context.order_url] * 3, context.requests
    assert context.finished == context.requests, "A request is still open for the server to push on"
    assert not context.websockets, context.websockets


@then("the response to the next request shows the change")
def change_on_next_poll(context: Context) -> None:
    assert run_one_interval(context).json()["status"] == "Preparing"
    expect(context.customer.locator("#status")).to_have_text("Preparing")
    context.customer.get_by_text("Inspector", exact=True).click()
    expect(context.customer.locator("#request-count")).to_have_text("4")
    log = context.customer.locator("#message-log > li")
    expect(log).to_have_count(8)
    expect(log.nth(0)).to_contain_text("IN #4 · Preparing · new")
    expect(log.nth(1)).to_contain_text("OUT #4 · GET order")
    expect(log.nth(2)).to_contain_text("IN #3 · Received · unchanged")
    log.nth(0).get_by_text("Payload", exact=True).click()
    expect(log.nth(0).locator("pre")).to_contain_text('"status":"Preparing"')
    print("The change stayed invisible with no poll, and appeared in the response to poll 4.")
