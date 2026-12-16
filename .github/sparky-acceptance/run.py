"""Run distinct selected test cases and bind genuine Vitest results to this checkout."""
from collections import defaultdict
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from gate import receipts, registry


def main():
    root = Path(__file__).resolve().parents[2]
    manifest = Path(__file__).with_name("registry.json")
    sha, output = sys.argv[1:]
    assert subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip() == sha
    rows = json.loads(manifest.read_text())
    groups = defaultdict(list)
    for row in registry(rows).values():
        groups[row["cwd"]].append(row)
    reports = []
    with tempfile.TemporaryDirectory() as tmp:
        for cwd, cases in sorted(groups.items()):
            folder = root / cwd
            files = sorted({case["file"] for case in cases})
            pattern = "(?:" + "|".join(re.escape(case["testName"]) for case in cases) + ")$"
            path = Path(tmp) / (folder.name + ".json")
            cmd = ["pnpm", "exec", "vp", "test", "run", *files, "-t", pattern, "--reporter=json", f"--outputFile={path}"]
            subprocess.run(cmd, cwd=folder, env={**os.environ,"RAYON_NUM_THREADS":"2"}, check=True)
            reports.append({"sha": sha, "cwd": cwd, "report": json.loads(path.read_text())})
    Path(output).write_text(json.dumps(receipts(rows, reports, sha)) + "\n")


if __name__ == "__main__":
    main()
