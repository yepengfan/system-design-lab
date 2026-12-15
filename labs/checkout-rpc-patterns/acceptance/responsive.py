import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

REPORTS = Path(os.environ["REPORTS"])

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    for label, width, height in (("desktop", 1366, 900), ("narrow", 390, 844)):
        page = browser.new_page(viewport={"width": width, "height": height})
        page.goto(os.environ["BASE_URL"])
        expect(page.locator("#bridge")).to_have_text("Browser bridge connected")
        page.get_by_role("radio", name="Live cart").check()
        page.get_by_role("button", name="Start live cart").click()
        page.get_by_role("button", name="Send scan").click()
        expect(page.locator("#result")).to_contain_text("Oat milk promotion applied")
        page.get_by_role("button", name="Finish sending").click()
        expect(page.locator("#status")).to_have_text("OK")
        page.locator("#trace [data-direction=receive]").last.click()
        expect(page.locator("#detail pre")).to_contain_text('"discount_cents": "100"')
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        page.evaluate("window.scrollTo(0, 0)")
        page.mouse.move(0, 0)
        page.screenshot(path=REPORTS / f"{label}.png", full_page=True)
        page.get_by_role("button", name="Reset trace").click()
        expect(page.locator("#status")).to_have_text("Idle")
        page.close()
    browser.close()
