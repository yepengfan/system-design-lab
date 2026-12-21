import time
from urllib.parse import urlsplit

from behave import given, then, when
from behave.runner import Context
from playwright.sync_api import expect

from acceptance.browser import APP_URL, create_order, tracking_path
from tests.tcp_gate import TcpGate

WATCH_EVENT_SOURCE = """
(() => {
  window.streams = [];
  window.EventSource = new Proxy(window.EventSource, {
    construct(NativeEventSource, args) {
      const source = new NativeEventSource(...args);
      const observation = {source, errors: [], events: [], opens: 0};
      window.streams.push(observation);
      source.addEventListener('open', () => observation.opens++);
      source.addEventListener('error', () => observation.errors.push(source.readyState));
      source.addEventListener('status', event => observation.events.push({
        id: event.lastEventId, type: event.type, data: JSON.parse(event.data)
      }));
      return source;
    }
  });
})();
"""


@given("a customer receives event 1 for a new order")
def first_event(context: Context) -> None:
    staff = context.browser.new_page()
    staff.goto(APP_URL)
    context.ticket = create_order(staff, "Sam", "Cappuccino")
    upstream = urlsplit(APP_URL)
    assert upstream.hostname is not None
    context.gate = TcpGate(upstream.hostname, upstream.port or 80)
    context.add_cleanup(context.gate.close)
    context.customer = context.browser.new_page()
    context.customer.add_init_script(WATCH_EVENT_SOURCE)
    path = tracking_path(context.ticket)
    context.stream_path = f"/api{path}/events"
    context.customer.goto(context.gate.url + path)
    expect(context.customer.locator("#status")).to_have_text("Received")
    assert context.customer.evaluate("window.streams[0].events") == [
        {"id": "1", "type": "status", "data": {"status": "Received"}},
    ]


@when("the customer's TCP stream is interrupted and retries are blocked")
def interrupt_stream(context: Context) -> None:
    assert context.gate.cut() > 0
    context.customer.wait_for_function(
        "window.streams[0].errors.includes(EventSource.CONNECTING) && "
        "window.streams[0].source.readyState === EventSource.CONNECTING"
    )
    expect(context.customer.locator("#connection")).to_have_text("Reconnecting")
    deadline = time.monotonic() + 8
    while not any(
        request.startswith(f"GET {context.stream_path} ") for request in context.gate.blocked_requests()
    ):
        assert time.monotonic() < deadline, "No automatic EventSource retry reached the TCP gate"
        time.sleep(.05)


@when("the barista starts preparing the order and marks it ready while the customer is offline")
def advance_offline(context: Context) -> None:
    context.ticket.get_by_role("button", name="Start preparing").click()
    expect(context.ticket.locator(".status-chip")).to_have_text("Preparing")
    context.ticket.get_by_role("button", name="Mark ready").click()
    expect(context.ticket.locator(".status-chip")).to_have_text("Ready")
    assert context.customer.evaluate("""
        window.streams.length === 1 && window.streams[0].opens === 1 &&
        window.streams[0].source.readyState === EventSource.CONNECTING &&
        window.streams[0].events.length === 1
    """)
    expect(context.customer.locator("#status")).to_have_text("Received")


@when("connectivity is restored for that stream")
def restore_stream(context: Context) -> None:
    stream_url = context.gate.url + context.stream_path
    with context.customer.expect_response(
        lambda response: response.url == stream_url and response.status == 200
    ) as reconnect:
        blocked = context.gate.restore()
        assert any(
            request.startswith(f"GET {context.stream_path} ")
            and "\r\nlast-event-id: 1\r\n" in request.lower()
            for request in blocked
        ), blocked
    context.reconnect = reconnect.value.request


@then("the original EventSource reconnects with Last-Event-ID 1")
def verify_cursor(context: Context) -> None:
    assert context.reconnect.header_value("last-event-id") == "1"
    expect(context.customer.locator("#connection")).to_have_text("Live updates")
    assert context.customer.evaluate("""
        window.streams.length === 1 && window.streams[0].opens === 2 &&
        window.streams[0].source.readyState === EventSource.OPEN
    """)
    print("Original EventSource retried at the TCP gate and reconnected with Last-Event-ID: 1.")


@then("receives events 2 and 3 in order")
def verify_delivery(context: Context) -> None:
    expect(context.customer.locator("#status")).to_have_text("Ready")
    events = context.customer.evaluate("window.streams[0].events")
    assert events == [
        {"id": "1", "type": "status", "data": {"status": "Received"}},
        {"id": "2", "type": "status", "data": {"status": "Preparing"}},
        {"id": "3", "type": "status", "data": {"status": "Ready"}},
    ], events
    context.customer.get_by_text("Inspector", exact=True).click()
    log = context.customer.locator("#message-log > li")
    expect(log).to_contain_text([
        "IN #3 · status", "IN #2 · status", "IN #1 · status",
        "OUT GET event stream", "IN Order", "OUT GET order",
    ])
    expect(log).to_have_count(6)
    expect(log.first.locator("time")).to_be_visible()
    log.first.get_by_text("Payload", exact=True).click()
    expect(log.first.locator("pre")).to_have_text('{"status":"Ready"}')
    expect(context.customer.locator("#connection-log")).to_contain_text("Reconnecting")
    print(f"Original page received: {events}")
