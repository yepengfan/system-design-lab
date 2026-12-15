import os
from pathlib import Path

from playwright.sync_api import sync_playwright

REPORTS = Path(os.environ["REPORTS"])


def before_all(context):
    context.playwright = sync_playwright().start()
    context.browser = context.playwright.chromium.launch()


def before_scenario(context, scenario):
    context.page = context.browser.new_page(viewport={"width": 1366, "height": 900})
    context.errors = []
    context.page.on("pageerror", lambda error: context.errors.append(str(error)))


def after_scenario(context, scenario):
    try:
        if scenario.status.name == "failed":
            context.page.screenshot(path=REPORTS / f"failure-{scenario.line}.png")
        assert not context.errors, context.errors
    finally:
        context.page.close()


def after_all(context):
    context.browser.close()
    context.playwright.stop()
