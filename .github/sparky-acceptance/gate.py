"""Count independently executed Sparky acceptance tests; do not infer success."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path, PurePosixPath
from typing import Any

IDEA = re.compile(r"F(?:0[1-9]|1[0-9]|20)[A-Z]")
CHECK = re.compile(r"[a-z][a-z0-9.-]{2,70}")
SHA = re.compile(r"[0-9a-f]{40}")
CWD = re.compile(r"sparky-desktop/source/(?:apps/[a-z0-9-]+|packages/[a-z0-9-]+|scripts)")
TEST = re.compile(r"(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\.(?:test|spec)\.[cm]?[jt]sx?")

class GateError(ValueError):
    pass

def strict_object(items: list[tuple[str, Any]]) -> dict:
    pairs = dict(items)
    if len(pairs) != len(items):
        raise GateError("Duplicate JSON key")
    return pairs

def read_json(p: Path) -> Any:
    if not p.is_file() or p.stat().st_size > 15 * 1024 * 1024:
        raise GateError("Missing or oversize report")
    return json.loads(p.read_text(), object_pairs_hook=strict_object)

def registry(rows: Any, minimum: int = 100) -> dict:
    if not isinstance(rows, list) or len(rows) < minimum:
        raise GateError("Not enough independent checks")
    checks = {}
    seen_selectors = set()
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"id", "ideaIds", "cwd", "file", "testName"}:
            raise GateError("Invalid check record")
        name, cwd, file, test = (row[k] for k in ("id", "cwd", "file", "testName"))
        if not all(isinstance(v, str) for v in (name, cwd, file, test)):
            raise GateError("Check selectors must be strings")
        if not CHECK.fullmatch(name) or not CWD.fullmatch(cwd) or not TEST.fullmatch(file):
            raise GateError("Unsafe check identifier or test path")
        if not test.strip() or len(test) > 240 or any(ord(c) < 32 for c in test):
            raise GateError("Unsafe or blank test name")
        ideas = row["ideaIds"]
        if not isinstance(ideas, list) or not ideas or any(not isinstance(x,str) or not IDEA.fullmatch(x) for x in ideas):
            raise GateError("Invalid linked idea IDs")
        selector = (cwd,file,test)
        if name in checks or selector in seen_selectors:
            raise GateError("Duplicate check or underlying test")
        checks[name] = row
        seen_selectors.add(selector)
    return checks

def digest(rows: Any) -> str:
    return hashlib.sha256(json.dumps(rows, separators=(",", ":"), sort_keys=True).encode()).hexdigest()

def receipts(rows: Any, runs: Any, expected_sha: str, minimum: int = 100) -> dict:
    checks = registry(rows,minimum)
    if not isinstance(expected_sha,str) or not SHA.fullmatch(expected_sha):
        raise GateError("An exact checked-out commit is required")
    if not isinstance(runs,list):
        raise GateError("No test-run reports")
    evidence = {}
    matched = set()
    for bundle in runs:
        if not isinstance(bundle,dict) or bundle.get("sha") != expected_sha:
            raise GateError("Test report commit mismatch")
        cwd=bundle.get("cwd")
        if not isinstance(cwd,str) or not CWD.fullmatch(cwd):
            raise GateError("Report has an unknown test workspace")
        result=bundle.get("report")
        files=result.get("testResults") if isinstance(result,dict) else None
        if not isinstance(files,list):
            raise GateError("Report has no concrete test files")
        for suite in files:
            name=suite.get("name","")
            tests=suite.get("assertionResults")
            if not isinstance(name,str) or not isinstance(tests,list):
                raise GateError("Malformed test file evidence")
            parts=PurePosixPath(name.replace("\\","/")).parts
            # Require the whole registered cwd/file suffix, not just a basename.
            for key, check in checks.items():
                if check["cwd"]!=cwd:
                    continue
                suffix=PurePosixPath(check["cwd"]+"/"+check["file"]).parts
                if tuple(parts[-len(suffix):])!=tuple(suffix):
                    continue
                for t in tests:
                    if check["testName"] not in (t.get("title"),t.get("fullName")):
                        continue
                    if key in evidence:
                        raise GateError(f"Ambiguous duplicate test: {key}")
                    canonical=(tuple(parts),t.get("fullName") or t.get("title"))
                    if canonical in matched:
                        raise GateError(f"One executed test would satisfy two checks: {key}")
                    matched.add(canonical)
                    evidence[key] = {"status":t.get("status"),"file":check["file"],"testName":check["testName"]}
    if set(checks)!=set(evidence):
        missing=sorted(set(checks)-set(evidence))
        raise GateError(f"{len(missing)} checks have no executed test: "+", ".join(missing[:10]))
    return {"sha":expected_sha,"manifest_sha256":digest(rows),"checks":evidence}

def verify(rows: Any, proof: dict, name: str, sha: str, minimum: int=100):
    checks=registry(rows,minimum)
    if not SHA.fullmatch(sha or "") or proof.get("sha")!=sha or proof.get("manifest_sha256")!=digest(rows):
        raise GateError("Evidence came from a different commit or manifest")
    if name not in checks or set(proof.get("checks",{}))!=set(checks):
        raise GateError("Unknown check or incomplete evidence contract")
    x=proof["checks"][name]
    expected=checks[name]
    if x.get("file")!=expected["file"] or x.get("testName")!=expected["testName"]:
        raise GateError("Evidence belongs to a different test selector")
    if x.get("status")!="passed":
        raise GateError(f"{name} did not pass: {x.get('status')}")
    return True

def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="mode",required=True)
    for action in ("matrix","receipts","verify"):
        f=sub.add_parser(action);f.add_argument("--manifest",required=True,type=Path)
        if action!="matrix": f.add_argument("--sha",required=True)
        if action=="receipts": f.add_argument("--reports",nargs="+",type=Path,required=True)
        if action=="verify":
            f.add_argument("--proof",required=True,type=Path)
            f.add_argument("--id",required=True)
    a=p.parse_args()
    try:
        rows=read_json(a.manifest)
        if a.mode=="matrix":
            print(json.dumps({"include":[{"check":name} for name in registry(rows)]},separators=(",",":")))
        elif a.mode=="receipts":
            print(json.dumps(receipts(rows,[read_json(r) for r in a.reports],a.sha),separators=(",",":")))
        else:
            verify(rows,read_json(a.proof),a.id,a.sha)
            print(f"{a.id} passed on {a.sha}")
    except (ValueError,KeyError,TypeError,AttributeError) as ex:
        p.exit(2,f"Acceptance gate failed: {ex}\n")
if __name__=="__main__":
    main()
