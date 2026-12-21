from behave.model import Scenario
from behave.runner import Context

from acceptance.browser import browser_session, capture_pages


def before_scenario(context: Context, scenario: Scenario) -> None:
    session = browser_session()
    context.browser = session.__enter__()
    context.add_cleanup(session.__exit__, None, None, None)


def after_scenario(context: Context, scenario: Scenario) -> None:
    if scenario.status.name != "passed":
        capture_pages(context.browser, scenario.feature.filename.rsplit("/", 1)[-1])
