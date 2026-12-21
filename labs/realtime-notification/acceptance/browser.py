import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import Browser, Locator, Page, expect, sync_playwright

APP_URL = os.environ.get("APP_URL", "http://app:8080")


@contextmanager
def browser_session() -> Iterator[Browser]:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            yield browser
        finally:
            browser.close()


def create_order(staff: Page, customer: str, drink: str) -> Locator:
    staff.get_by_label("Customer name").fill(customer)
    staff.get_by_label("Drink").fill(drink)
    staff.get_by_role("button", name="Create order").click()
    ticket = staff.get_by_role("article").filter(has_text=drink)
    expect(ticket).to_contain_text("Received")
    return ticket


def track_in_new_tab(staff: Page, ticket: Locator) -> Page:
    with staff.expect_popup() as popup:
        ticket.get_by_role("link", name="Open customer view").click()
    return popup.value


def tracking_path(ticket: Locator) -> str:
    url = ticket.get_by_role("link", name="Open customer view").get_attribute("href")
    assert url and url.startswith("/orders/"), url
    return url


def capture_pages(browser: Browser, feature: str) -> None:
    report_dir = Path("/reports")
    if not report_dir.is_dir():
        return
    for index, page in enumerate(page for context in browser.contexts for page in context.pages):
        try:
            page.screenshot(path=report_dir / f"{feature}-{index}.png", timeout=3000)
        except Exception as error:
            print(f"Unable to capture {page.url}: {error}")
