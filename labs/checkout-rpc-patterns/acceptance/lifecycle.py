import os
import sys

from playwright.sync_api import expect, sync_playwright


def main():
    mode, barcode = sys.argv[1:]
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()
        page.add_init_script(
            "sessionStorage.checkoutSession = '6ca3b0c28d8949c894a391cd25598616';"
        )
        page.goto(os.environ["BASE_URL"])
        expect(page.locator("#bridge")).to_have_text("Browser bridge connected")
        if mode == "create":
            expect(page.locator("#status")).to_have_text("Idle")
            page.locator("#barcode").fill(barcode)
            page.locator("#start").click()
        if mode in ("create", "survives"):
            expect(page.locator("#status")).to_have_text("OK")
            page.locator("#trace [data-direction=send]").click()
            expect(page.locator("#detail pre")).to_contain_text(f'"barcode": "{barcode}"')
        else:
            expect(page.locator("#status")).to_have_text("Idle")
            expect(page.locator("#trace button")).to_have_count(0)
        print(f"Browser lifecycle check passed: {mode} ({barcode})")
        browser.close()


if __name__ == "__main__":
    main()
