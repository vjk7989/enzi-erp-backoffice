#!/usr/bin/env python3
"""Edge-case checks for .github/workflows/ci.yml (sub-task S0.3.1).

Usage: python scripts/check_ci_workflow.py
Exits non-zero with a list of failures if any acceptance criterion is violated.
Dependencies: PyYAML + stdlib only.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"
ZEROS = "0" * 40
REAL_SHA = "3f786850e387550fdab836ed7e6dc881de23001b"

failures: list[str] = []
passes: list[str] = []


def check(cond: bool, label: str, detail: str = "") -> bool:
    if cond:
        passes.append(label)
    else:
        failures.append(f"{label}: {detail}" if detail else label)
    return cond


def norm(expr) -> str:
    """Collapse whitespace so `${{ a }}` and `${{a}}` compare equal."""
    return re.sub(r"\s+", "", str(expr))


def load() -> tuple[dict, str]:
    if not WORKFLOW.is_file():
        print(f"FAIL: workflow not found at {WORKFLOW}")
        sys.exit(2)
    text = WORKFLOW.read_text(encoding="utf-8")
    try:
        doc = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        print(f"FAIL: ci.yml is not valid YAML: {exc}")
        sys.exit(2)
    if not isinstance(doc, dict):
        print("FAIL: ci.yml top level is not a mapping")
        sys.exit(2)
    return doc, text


def get_on(doc: dict):
    # Edge: YAML 1.1 parses bare `on` as boolean True.
    if "on" in doc:
        return doc["on"]
    return doc.get(True)


# ---------------------------------------------------------------- AC1
def ac1_triggers_permissions(doc: dict) -> None:
    on = get_on(doc)
    check(isinstance(on, dict), "AC1 `on` is a mapping (handles on->True)", f"got {on!r}")
    if not isinstance(on, dict):
        return
    check(set(on.keys()) == {"push", "pull_request"}, "AC1 only push + pull_request triggers",
          f"got {sorted(map(str, on.keys()))}")

    push = on.get("push") or {}
    check(isinstance(push, dict) and push.get("branches") == ["main"],
          "AC1 push restricted to branches [main]", f"got {push!r}")
    if isinstance(push, dict):
        for k in ("branches-ignore", "tags", "paths", "paths-ignore"):
            check(k not in push, f"AC1 push has no `{k}` filter", f"found {push.get(k)!r}")

    pr = on.get("pull_request")
    # Any branch: either null/empty, or no branch filter at all.
    pr_ok = pr is None or pr == {} or (
        isinstance(pr, dict) and not ({"branches", "branches-ignore", "paths", "paths-ignore"} & set(pr))
    )
    check(pr_ok, "AC1 pull_request runs on any branch (no branch/path filter)", f"got {pr!r}")

    perms = doc.get("permissions")
    check(perms == {"contents": "read"}, "AC1 top-level permissions exactly {contents: read}",
          f"got {perms!r}")
    for jid, job in (doc.get("jobs") or {}).items():
        check("permissions" not in (job or {}), f"AC1 job `{jid}` does not widen permissions",
              f"found {(job or {}).get('permissions')!r}")


# ---------------------------------------------------------------- AC2
def ac2_concurrency(doc: dict) -> None:
    c = doc.get("concurrency")
    check(isinstance(c, dict), "AC2 concurrency is a mapping", f"got {c!r}")
    if not isinstance(c, dict):
        return
    group = norm(c.get("group", ""))
    check("github.workflow" in group and "github.ref" in group,
          "AC2 concurrency group includes github.workflow and github.ref", f"got {c.get('group')!r}")
    # Must be github.ref, not github.sha / run_id (which would never collide).
    check("github.run_id" not in group and "github.sha" not in group,
          "AC2 concurrency group is not unique-per-run", f"got {c.get('group')!r}")
    cip = c.get("cancel-in-progress")
    check(cip is not True, "AC2 cancel-in-progress is not unconditionally true (would cancel main pushes)")
    check(norm(cip) in ("${{github.event_name=='pull_request'}}", '${{github.event_name=="pull_request"}}'),
          "AC2 cancel-in-progress true only for pull_request", f"got {cip!r}")


# ---------------------------------------------------------------- AC3/4/5 helpers
def steps_of(job: dict) -> list[dict]:
    return [s for s in (job.get("steps") or []) if isinstance(s, dict)]


def find_uses(steps, prefix):
    return [s for s in steps if str(s.get("uses", "")).split("@")[0] == prefix]


def ac3_job(doc: dict) -> dict | None:
    jobs = doc.get("jobs") or {}
    check(len(jobs) == 1, "AC3 exactly one job", f"got {list(jobs)}")
    if not jobs:
        return None
    job = next(iter(jobs.values())) or {}
    check(job.get("runs-on") == "ubuntu-latest", "AC3 runs-on ubuntu-latest", f"got {job.get('runs-on')!r}")
    steps = steps_of(job)

    co = find_uses(steps, "actions/checkout")
    check(len(co) == 1 and co[0]["uses"] == "actions/checkout@v4", "AC3 actions/checkout@v4 present",
          f"got {[s.get('uses') for s in co]}")
    if co:
        fd = (co[0].get("with") or {}).get("fetch-depth")
        check(fd == 0 and fd is not False, "AC3 checkout fetch-depth: 0 (full history for --affected)",
              f"got {fd!r}")

    pn = find_uses(steps, "pnpm/action-setup")
    check(len(pn) == 1 and pn[0]["uses"] == "pnpm/action-setup@v4", "AC3 pnpm/action-setup@v4 present",
          f"got {[s.get('uses') for s in pn]}")
    if pn:
        w = pn[0].get("with") or {}
        check("version" not in w, "AC3 pnpm/action-setup has NO hard-coded version",
              f"found version={w.get('version')!r}")

    sn = find_uses(steps, "actions/setup-node")
    check(len(sn) == 1 and sn[0]["uses"] == "actions/setup-node@v4", "AC3 actions/setup-node@v4 present",
          f"got {[s.get('uses') for s in sn]}")
    if sn:
        w = sn[0].get("with") or {}
        check(str(w.get("node-version")) == "22", "AC3 node-version 22", f"got {w.get('node-version')!r}")
        check(w.get("cache") == "pnpm", "AC3 setup-node cache: pnpm", f"got {w.get('cache')!r}")

    # Ordering: pnpm must be installed before setup-node's pnpm cache resolves it.
    if pn and sn and co:
        i_co, i_pn, i_sn = steps.index(co[0]), steps.index(pn[0]), steps.index(sn[0])
        check(i_co < i_pn < i_sn, "AC3 step order checkout < pnpm/action-setup < setup-node",
              f"indices {i_co},{i_pn},{i_sn}")

    installs = [s for s in steps if re.search(r"\bpnpm\s+install\b", str(s.get("run", "")))]
    check(len(installs) == 1, "AC3 exactly one pnpm install step", f"found {len(installs)}")
    if installs:
        check("--frozen-lockfile" in installs[0]["run"], "AC3 pnpm install --frozen-lockfile",
              f"got {installs[0]['run']!r}")
        if sn:
            check(steps.index(installs[0]) > steps.index(sn[0]), "AC3 install runs after setup-node")
    return job


def ac4_cache(job: dict) -> None:
    steps = steps_of(job)
    caches = find_uses(steps, "actions/cache")
    check(len(caches) == 1 and caches[0]["uses"] == "actions/cache@v4", "AC4 actions/cache@v4 present",
          f"got {[s.get('uses') for s in caches]}")
    if not caches:
        return
    w = caches[0].get("with") or {}
    check(str(w.get("path", "")).strip() == ".turbo", "AC4 cache path is .turbo", f"got {w.get('path')!r}")
    key = norm(w.get("key", ""))
    check("runner.os" in key, "AC4 cache key includes runner.os", f"got {w.get('key')!r}")
    check("github.sha" in key, "AC4 cache key includes github.sha", f"got {w.get('key')!r}")
    rk = [norm(x) for x in str(w.get("restore-keys", "")).splitlines() if x.strip()]
    check(len(rk) >= 1, "AC4 restore-keys present", f"got {w.get('restore-keys')!r}")
    if rk:
        prefix = rk[0]
        check(key.startswith(prefix) and key != prefix and "github.sha" not in prefix,
              "AC4 restore-key is a strict prefix of key without github.sha",
              f"key={key!r} restore={prefix!r}")


def ac5_command(job: dict) -> str | None:
    steps = steps_of(job)
    turbo = [s for s in steps if "turbo" in str(s.get("run", "")) and "run" in s]
    check(len(turbo) == 1, "AC5 exactly one turbo step", f"found {len(turbo)}")
    if not turbo:
        return None
    step = turbo[0]
    script = step["run"]
    m = re.search(r"turbo\s+run\s+lint\s+typecheck\s+test\s+build\s+--affected\s+--cache-dir=\.turbo(\s|$)",
                  script)
    check(bool(m), "AC5 runs `turbo run lint typecheck test build --affected --cache-dir=.turbo`",
          f"script={script!r}")
    check(re.search(r"TURBO_SCM_BASE=\"?\$\{?BASE_SHA", script) is not None
          or "TURBO_SCM_BASE" in str((step.get("env") or {})),
          "AC5 TURBO_SCM_BASE is set from BASE_SHA", f"script={script!r}")

    base_expr = norm((step.get("env") or {}).get("BASE_SHA", ""))
    check("github.event.pull_request.base.sha" in base_expr, "AC5 BASE_SHA uses PR base sha",
          f"got {base_expr!r}")
    check("github.event.before" in base_expr, "AC5 BASE_SHA uses github.event.before", f"got {base_expr!r}")
    check(re.search(r"github\.event_name==['\"]pull_request['\"]&&github\.event\.pull_request\.base\.sha"
                    r"\|\|github\.event\.before", base_expr) is not None,
          "AC5 BASE_SHA selects PR base on pull_request else event.before", f"got {base_expr!r}")
    # Head sha must never be used as base (would make --affected empty).
    check("github.sha" not in base_expr and "head.sha" not in base_expr,
          "AC5 BASE_SHA never uses the head sha", f"got {base_expr!r}")

    shell = step.get("shell")
    check(shell in (None, "bash"), "AC5 step runs under bash (default on ubuntu)", f"shell={shell!r}")
    return script


def ac5_shell_fallback(script: str) -> None:
    """Execute the BASE_SHA branch in real bash with the pnpm line replaced by echo."""
    bash = shutil.which("bash")
    if os.name == "nt":
        git_bash = Path(r"C:\Program Files\Git\bin\bash.exe")
        if git_bash.is_file():
            bash = str(git_bash)
    if not check(bash is not None, "AC5 bash available to exercise fallback", "bash not on PATH"):
        return

    lines = script.splitlines()
    turbo_idx = [i for i, ln in enumerate(lines) if "turbo run" in ln]
    if not check(len(turbo_idx) == 1, "AC5 single turbo command line in script", f"found {turbo_idx}"):
        return
    lines[turbo_idx[0]] = 'echo "$BASE_SHA"'
    test_script = "set -eu\n" + "\n".join(lines) + "\n"

    cases = [("empty", "", "HEAD^"), ("40 zeros", ZEROS, "HEAD^"), ("real sha", REAL_SHA, REAL_SHA),
             # boundary: 39 / 41 zeros are not the null sha and must pass through untouched
             ("39 zeros", "0" * 39, "0" * 39), ("41 zeros", "0" * 41, "0" * 41)]
    for label, value, expected in cases:
        env = dict(os.environ, BASE_SHA=value)
        try:
            out = subprocess.run([bash, "-c", test_script], env=env, capture_output=True, text=True,
                                 timeout=30)
        except (OSError, subprocess.TimeoutExpired) as exc:
            check(False, f"AC5 fallback [{label}] executes", str(exc))
            continue
        got = out.stdout.strip()
        check(out.returncode == 0 and got == expected,
              f"AC5 fallback BASE_SHA={label!r} -> {expected}",
              f"rc={out.returncode} stdout={got!r} stderr={out.stderr.strip()!r}")

    # Unset (not just empty) BASE_SHA under `set -u` must not crash.
    env = {k: v for k, v in os.environ.items() if k != "BASE_SHA"}
    out = subprocess.run([bash, "-c", "\n".join(lines)], env=env, capture_output=True, text=True, timeout=30)
    check(out.returncode == 0 and out.stdout.strip() == "HEAD^", "AC5 fallback with BASE_SHA unset -> HEAD^",
          f"rc={out.returncode} stdout={out.stdout.strip()!r}")


# ---------------------------------------------------------------- AC6 + pins
def ac6_security(doc: dict, text: str) -> None:
    check(re.search(r"\bsecrets\.", text) is None and "secrets:" not in text,
          "AC6 no secrets referenced", "found `secrets` in ci.yml")
    check("GITHUB_TOKEN" not in text and "github.token" not in text,
          "AC6 no token referenced", "found token reference")
    jobs = doc.get("jobs") or {}
    deployish = [j for j in jobs if re.search(r"deploy|release|publish", str(j), re.I)]
    check(not deployish, "AC6 no deploy/release job", f"found {deployish}")
    for jid, job in jobs.items():
        check("environment" not in (job or {}), f"AC6 job `{jid}` has no deployment environment")
        for s in steps_of(job or {}):
            r = str(s.get("run", ""))
            check(not re.search(r"\b(deploy|publish|docker\s+push|vercel|wrangler)\b", r, re.I),
                  "AC6 no deploy commands in run steps", f"run={r!r}")

    env_sources = [doc.get("env") or {}]
    for job in jobs.values():
        env_sources.append((job or {}).get("env") or {})
    vals = [e.get("TURBO_TELEMETRY_DISABLED") for e in env_sources if "TURBO_TELEMETRY_DISABLED" in e]
    check(bool(vals), "AC6 TURBO_TELEMETRY_DISABLED set at workflow or job level")
    for v in vals:
        check(str(v).strip().lower() in ("1", "true"), "AC6 TURBO_TELEMETRY_DISABLED is truthy (1/true)",
              f"got {v!r}")


def pins(doc: dict) -> None:
    uses = []
    for job in (doc.get("jobs") or {}).values():
        if (job or {}).get("uses"):
            uses.append(job["uses"])
        uses += [s["uses"] for s in steps_of(job or {}) if "uses" in s]
    check(bool(uses), "PIN at least one `uses:` found")
    for u in uses:
        check(re.fullmatch(r"[\w.-]+/[\w./-]+@v\d+", str(u)) is not None,
              f"PIN `{u}` pinned to a major version @vN",
              "must be owner/repo@vN (no branch, no @latest, no missing ref)")


def main() -> int:
    doc, text = load()
    ac1_triggers_permissions(doc)
    ac2_concurrency(doc)
    job = ac3_job(doc)
    if job is not None:
        ac4_cache(job)
        script = ac5_command(job)
        if script:
            ac5_shell_fallback(script)
    ac6_security(doc, text)
    pins(doc)

    for p in passes:
        print(f"PASS  {p}")
    for f in failures:
        print(f"FAIL  {f}")
    print(f"\n{len(passes)} passed, {len(failures)} failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
