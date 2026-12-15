import asyncio
import json
import os

import aiohttp
from playwright.async_api import async_playwright, expect


async def main() -> None:
    base_url = os.environ["BASE_URL"]
    async with async_playwright() as playwright, aiohttp.ClientSession() as http:
        browser = await playwright.chromium.launch()
        page = await browser.new_page()
        await page.goto(base_url)
        await expect(page.locator("#bridge")).to_have_text("Browser bridge connected")
        await page.get_by_role("button", name="Look up product").click()
        await expect(page.locator("#status")).to_have_text("OK")
        session = await page.evaluate("sessionStorage.checkoutSession")
        await page.goto("about:blank")

        # Hold a connection with the same session while ignoring native WebSocket pings.
        # This recreates the gateway's view after the browser-side connection drops.
        async with http.ws_connect(f"{base_url}/bridge?session={session}",
                                   origin=base_url, autoping=False) as stale:
            assert (await stale.receive_json(timeout=3))["history"]
            duplicate = await browser.new_page()
            await duplicate.add_init_script(
                f"sessionStorage.checkoutSession = {json.dumps(session)};"
            )
            await duplicate.goto(base_url)
            assert (await stale.receive(timeout=3)).type == aiohttp.WSMsgType.PING
            retry = await stale.receive(timeout=5)
            assert retry.type == aiohttp.WSMsgType.PING, retry
            await stale.pong(retry.data)
            await expect(duplicate.locator("#bridge")).to_have_text("Browser bridge connected")
            await expect(duplicate.locator("#trace button")).to_have_count(0)
            assert await duplicate.evaluate("sessionStorage.checkoutSession") != session
            await duplicate.close()

            await page.goto(base_url)
            await expect(page.locator("#bridge")).to_have_text("Browser bridge reconnecting")
            await stale.close()
            await expect(page.locator("#bridge")).to_have_text("Browser bridge connected")
            await expect(page.locator("#result")).to_contain_text("Oat milk")
            assert await page.evaluate("sessionStorage.checkoutSession") == session

        await page.get_by_role("radio", name="Live cart").check()
        await page.get_by_role("button", name="Start live cart").click()
        await page.get_by_role("button", name="Send scan").click()
        await expect(page.locator("#result")).to_contain_text("Total $4.80")
        await page.reload()
        await expect(page.locator("#bridge")).to_have_text("Browser bridge connected")
        await expect(page.locator("#status")).to_have_text("CANCELLED")
        assert await page.evaluate("sessionStorage.checkoutSession") == session
        await browser.close()
    print("Chromium verified slow-peer isolation, stale reconnect, and active-call reload")


if __name__ == "__main__":
    asyncio.run(main())
