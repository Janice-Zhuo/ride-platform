"""Run all HTTP contract suites against the JARs built in this checkout."""

import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
SERVICES = {"gateway": 18080, "identity": 18081, "fleet": 18082, "ride": 18083,
            "operations": 18084, "realtime": 18085}


def wait_for_services(processes, urls):
    pending = set(processes)
    deadline = time.monotonic() + 120
    while pending and time.monotonic() < deadline:
        for name, process in processes.items():
            if process.poll() is not None:
                raise RuntimeError(f"{name} exited with status {process.returncode}")
            if name in pending:
                try:
                    with urlopen(urls[name] + "/actuator/health", timeout=2) as response:
                        if json.load(response).get("status") == "UP":
                            pending.remove(name)
                except (URLError, TimeoutError):
                    pass
        if pending:
            time.sleep(1)
    if pending:
        raise RuntimeError(f"Timed out waiting for {', '.join(sorted(pending))}")


def run_suites(urls):
    fixtures = json.loads((ROOT / "tests/contract/ci-fixtures.json").read_text(encoding="utf-8"))
    env = {**fixtures, **os.environ, "CONTRACT_BASE_URL": urls["gateway"]}
    env.update({f"CONTRACT_{name.upper()}_URL": url for name, url in urls.items()})
    mvn = [shutil.which("mvn") or "mvn", "-B", "-ntp"]
    node_tests = sorted((ROOT / "tests/contract").glob("*.test.mjs"))
    if not node_tests:
        raise RuntimeError("No Node HTTP contract tests found")
    acceptance_tests = sorted((ROOT / "tests/acceptance").glob("*.test.mjs"))
    if not acceptance_tests:
        raise RuntimeError("No audit acceptance tests found")
    reports = ROOT / "target/api-contract-reports"
    reports.mkdir(parents=True, exist_ok=True)
    suites = {
        "JUnit HTTP contracts": [*mvn, "-f", "backend/contract-tests/pom.xml", "-DfailIfNoTests=true", "test"],
        # The packaged fleet JAR is serving requests. Run both Failsafe goals without repackaging it.
        "Fleet integration contracts": [*mvn, "-f", "backend/fleet/pom.xml", "-Pcontract-tests",
                                       "test-compile", "failsafe:integration-test", "failsafe:verify"],
        "Node HTTP contracts": ["node", "--test", *node_tests],
        "Acceptance environment": ["node", "scripts/check-acceptance-env.mjs"],
        "Audit acceptance": ["node", "--test", "--test-concurrency=1",
                             "--test-reporter=tap", "--test-reporter-destination=stdout",
                             "--test-reporter=junit",
                             f"--test-reporter-destination={reports / 'acceptance.xml'}",
                             *acceptance_tests],
    }
    results = {}
    for name, command in suites.items():
        print(f"::group::{name}", flush=True)
        try:
            prepare = env.get("CONTRACT_AUDIT_PREPARE")
            if prepare:
                subprocess.run([sys.executable, str((ROOT / prepare).resolve())],
                               cwd=ROOT, env=env, timeout=120, check=True)
            results[name] = subprocess.run(command, cwd=ROOT, env=env, timeout=600).returncode
        except (OSError, subprocess.TimeoutExpired, subprocess.CalledProcessError) as error:
            print(f"{name}: {error}", file=sys.stderr)
            results[name] = 1
        print("::endgroup::", flush=True)
    summary = "\n".join(f"- {name} — {'FAIL' if code else 'PASS'}" for name, code in results.items())
    print(summary)
    (reports / "summary.txt").write_text(summary, encoding="utf-8")
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as report:
            print(summary, file=report)
    return int(any(results.values()))


def main():
    for port in SERVICES.values():
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))
    urls = {name: f"http://127.0.0.1:{port}" for name, port in SERVICES.items()}
    routes = {f"{name.upper()}_SERVICE_URI": url for name, url in urls.items() if name != "gateway"}
    env = {**os.environ, **routes, "NACOS_ENABLED": "false", "SPRING_PROFILES_ACTIVE": "local",
           "SERVER_ADDRESS": "127.0.0.1"}
    processes = {}
    directory = ROOT / "target/api-contract-reports/services"
    directory.mkdir(parents=True, exist_ok=True)
    try:
        for name, port in SERVICES.items():
            jar, = (ROOT / "backend" / name / "target").glob(f"{name}-service-*.jar")
            with (Path(directory) / f"{name}.log").open("wb") as log:
                processes[name] = subprocess.Popen(
                    ["java", "-Xmx256m", "-XX:ActiveProcessorCount=2", "-jar", jar],
                    env={**env, "SERVER_PORT": str(port)}, stdout=log, stderr=subprocess.STDOUT)
        wait_for_services(processes, urls)
        return run_suites(urls)
    except Exception:
        for log in sorted(Path(directory).glob("*.log")):
            print(log.name, log.read_text(encoding="utf-8", errors="replace")[-4000:], file=sys.stderr)
        raise
    finally:
        for process in processes.values():
            process.kill()
        for process in processes.values():
            process.wait()


if __name__ == "__main__":
    sys.exit(main())
