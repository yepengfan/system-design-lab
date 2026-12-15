import json
import sys
from pathlib import Path

for report in sys.argv[1:]:
    features = json.loads(Path(report).read_text())
    scenarios = [item for feature in features for item in feature["elements"] if item["type"] == "scenario"]
    if not scenarios:
        raise SystemExit(f"{report}: no scenarios executed")
    for scenario in scenarios:
        failed = [
            step["name"] for step in scenario["steps"]
            if step.get("result", {}).get("status") != "passed"
        ]
        if not scenario["steps"] or failed or scenario["status"] != "passed":
            raise SystemExit(f"{report}: {scenario['name']} did not pass every step: {failed}")
    print(f"{report}: verified {len(scenarios)} scenario(s)")
