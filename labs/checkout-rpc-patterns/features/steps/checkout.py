import os

from behave import given, then, when
from playwright.sync_api import expect


def button(context, name):
    return context.page.get_by_role("button", name=name, exact=True)


def trace(context, message, direction="receive"):
    return context.page.locator(f'#trace [data-direction="{direction}"]').filter(has_text=message)


def result(context):
    return context.page.locator("#result")


def choose(context, name):
    context.page.get_by_role("radio", name=name).check()


@given("a fresh checkout in the browser")
def fresh_checkout(context):
    context.page.goto(os.environ["BASE_URL"])
    expect(context.page.locator("#bridge")).to_have_text("Browser bridge connected")


@when('the shopper looks up barcode "{barcode}"')
def lookup(context, barcode):
    context.page.locator("#barcode").fill(barcode)
    button(context, "Look up product").click()


@then('they see "{text}" and a final status of "{status}"')
def result_with_status(context, text, status):
    expect(result(context)).to_contain_text(text)
    final_status(context, status)


@then("the inspector shows the decoded Product and its payload size")
def inspect_product(context):
    trace(context, "Product").click()
    expect(context.page.locator("#detail pre")).to_contain_text('"barcode": "1001"')
    expect(context.page.locator("#detail")).to_contain_text("serialized protobuf payload bytes")
    expect(context.page.locator("#detail")).to_contain_text("Unary")


@when("the shopper opens a second tab with the same browser storage")
def open_second_tab(context):
    with context.page.expect_popup() as popup:
        context.page.evaluate("window.open('about:blank')")
    context.second_tab = popup.value
    original_session = context.page.evaluate("sessionStorage.checkoutSession")
    assert context.second_tab.evaluate("sessionStorage.checkoutSession") == original_session
    context.second_tab.goto(os.environ["BASE_URL"])


@then('the second tab can look up "{barcode}" with an independent trace')
def independent_trace(context, barcode):
    second = context.second_tab
    expect(second.locator("#bridge")).to_have_text("Browser bridge connected")
    assert second.evaluate("sessionStorage.checkoutSession") != context.page.evaluate(
        "sessionStorage.checkoutSession"
    )
    expect(second.locator("#trace button")).to_have_count(0)
    second.locator("#barcode").fill(barcode)
    second.get_by_role("button", name="Look up product").click()
    expect(second.locator("#result")).to_contain_text("Sourdough")
    expect(second.locator("#status")).to_have_text("OK")
    expect(result(context)).to_contain_text("Oat milk")
    expect(trace(context, "Product")).to_have_count(1)


@then("the first tab keeps its original trace on reload")
def original_trace(context):
    context.page.reload()
    expect(context.page.locator("#bridge")).to_have_text("Browser bridge connected")
    expect(result(context)).to_contain_text("Oat milk")
    expect(trace(context, "Product")).to_have_count(1)


@when("the shopper requests delivery quotes")
def quotes(context):
    choose(context, "Delivery quotes")
    button(context, "Request quotes").click()


@when("the shopper requests delivery quotes with a one-second deadline")
def short_quote_deadline(context):
    choose(context, "Delivery quotes")
    context.page.locator("#deadline").select_option("1")
    button(context, "Request quotes").click()


@then("Swift appears while the other carriers are pending")
def first_quote(context):
    expect(result(context)).to_contain_text("Swift")
    expect(trace(context, "DeliveryQuote")).to_have_count(1)
    final_status(context, "Active")
    expect(context.page.locator("#first")).to_contain_text(" ms")


@then("all three carriers eventually appear")
def all_quotes(context):
    expect(trace(context, "DeliveryQuote")).to_have_count(3)
    expect(result(context)).to_contain_text("Parcel Post")
    expect(result(context)).to_contain_text("Green Route")
    final_status(context, "OK")
    expect(context.page.locator("#elapsed")).to_contain_text(" ms")


@when("the shopper cancels the call")
def cancel(context):
    button(context, "Cancel call").click()


@then('the final status is "{status}"')
def final_status(context, status):
    expect(context.page.locator("#status")).to_have_text(status)


@then("only one DeliveryQuote was received")
def one_quote(context):
    expect(trace(context, "DeliveryQuote")).to_have_count(1)


@when("the shopper opens the basket calculator")
def start_basket(context):
    choose(context, "Basket calculator")
    button(context, "Start basket").click()


@when("the shopper opens the live cart")
def start_live(context):
    choose(context, "Live cart")
    button(context, "Start live cart").click()


@when('the shopper scans barcode "{barcode}"')
def scan(context, barcode):
    context.page.locator("#barcode").fill(barcode)
    button(context, "Send scan").click()


@when('the shopper removes barcode "{barcode}"')
def remove(context, barcode):
    context.page.locator("#barcode").fill(barcode)
    button(context, "Send removal").click()


@then("the basket summary is held while the request stream remains open")
def pending_basket(context):
    expect(trace(context, "BasketItem", "send")).to_have_count(2)
    expect(result(context)).to_contain_text("Collecting scans")
    expect(trace(context, "BasketSummary")).to_have_count(0)
    expect(button(context, "Finish sending")).to_be_enabled()


@when("the shopper finishes sending")
def finish(context):
    button(context, "Finish sending").click()


@then("the half-close precedes the sole BasketSummary")
def half_close(context):
    expect(trace(context, "BasketSummary")).to_have_count(1)
    labels = context.page.locator("#trace .label").all_text_contents()
    assert labels.index("Gateway half-closed the request stream") < labels.index("BasketSummary")


@then("they see a cart update before finishing")
def first_update(context):
    expect(trace(context, "CartUpdate").first).to_be_visible()
    expect(button(context, "Finish sending")).to_be_enabled()


@then('they see "{text}" before finishing')
def result_before_finish(context, text):
    expect(result(context)).to_contain_text(text)
    expect(button(context, "Finish sending")).to_be_enabled()


@then("the trace connects the original scan to two cart updates")
def inspect_updates(context):
    updates = trace(context, "CartUpdate")
    expect(updates).to_have_count(4)
    matches = []
    for update in updates.all():
        update.click()
        payload = context.page.locator("#detail pre").inner_text()
        if '"action_id": 1' in payload:
            matches.append(payload)
    assert len(matches) == 2
    assert "Oat milk promotion applied" in matches[1]
