import sys
from pathlib import Path
from xml.etree import ElementTree

reports = Path(sys.argv[1])
features = Path("features")
scenarios = sum(
    line.lstrip().startswith("Scenario:")
    for feature in features.glob("*.feature")
    for line in feature.read_text().splitlines()
)
cases = [
    node for report in reports.glob("TESTS-*.xml")
    for node in ElementTree.parse(report).getroot().iter("testcase")
]
assert scenarios > 0 and len(cases) == scenarios, (scenarios, len(cases))
for case in cases:
    for tag in ("skipped", "error", "failure"):
        assert case.find(tag) is None, case.attrib
print(f"All {scenarios} required browser scenarios executed")
