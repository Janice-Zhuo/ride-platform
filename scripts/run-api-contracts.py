"""Run all HTTP contract suites against the JARs built in this checkout."""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from tempfile import TemporaryDirectory
from urllib.error import URLError
from urllib.request import Request, urlopen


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


def seed_business_data(urls, mailbox, env):
    def send(service, path, data, expected, token=None, method="POST"):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = Request(urls[service] + path, json.dumps(data).encode(), headers, method=method)
        with urlopen(request, timeout=8) as response:
            if response.status != expected:
                raise RuntimeError(f"{path}: expected {expected}, got {response.status}")
            return None if expected == 204 else json.load(response)

    def login(email, role):
        challenge = send("identity", "/api/identity/email-codes", {"email": email, "purpose": "LOGIN"}, 202)
        messages = [json.loads(line) for line in mailbox.read_text(encoding="utf-8").splitlines()]
        code = next(message["code"] for message in reversed(messages)
                    if message["email"] == email and message["expiresAt"] == challenge["expiresAt"])
        session = send("identity", "/api/identity/sessions", {
            "challengeId": challenge["challengeId"], "email": email, "code": code, "role": role,
        }, 200)
        return session

    token = login("ci-fleet-admin@example.invalid", "ADMIN")["accessToken"]
    env["CONTRACT_PASSENGER_TOKEN"] = login("ci-passenger@example.invalid", "PASSENGER")["accessToken"]
    env["CONTRACT_OTHER_PASSENGER_TOKEN"] = login("ci-other-passenger@example.invalid", "PASSENGER")["accessToken"]
    guide_path = "/api/operations/admin/guides"
    for kind in ("PUBLISHED", "DRAFT"):
        guide = send("operations", guide_path, {"cityId": env["CONTRACT_ENABLED_CITY_ID"],
                     "title": f"CI {kind}", "bodyMarkdown": "CI guide"}, 201, token)
        env[f"CONTRACT_{kind}_GUIDE_ID"] = guide["guideId"]
        if kind == "PUBLISHED":
            send("operations", f"{guide_path}/{guide['guideId']}/status", {"status": kind}, 200, token, "PUT")
    vehicle = send("fleet", "/api/fleet/admin/vehicles", {
        "plateNo": "CI-BIND-001", "vehicleType": "ECONOMY", "seatCount": 4, "enabled": True,
    }, 201, token)
    env.update(CONTRACT_ADMIN_TOKEN=token, CONTRACT_VEHICLE_ID=vehicle["vehicleId"])
    for index, role in enumerate(("PENDING", "NEAR", "FAR")):
        driver = login(f"ci-fleet-{role.lower()}@example.invalid", "DRIVER")
        driver_id = driver["profile"]["accountId"]
        driver_token = driver["accessToken"]
        application = send("fleet", "/api/fleet/drivers/applications", {
            "realName": f"CI {role}", "licenseNumber": f"CI-{role}",
            "licenseImageUrl": "https://example.invalid/license", "identityImageUrl": "https://example.invalid/id",
        }, 201, driver_token)
        if role == "PENDING":
            env.update(CONTRACT_PENDING_DRIVER_TOKEN=driver_token, CONTRACT_APPLICATION_ID=application["applicationId"])
            continue
        send("fleet", f"/api/fleet/admin/drivers/{driver_id}/audit", {
            "applicationId": application["applicationId"], "decision": "APPROVED",
        }, 200, token, "PUT")
        car = send("fleet", "/api/fleet/admin/vehicles", {
            "plateNo": f"CI-SEARCH-{role}", "vehicleType": "ECONOMY", "seatCount": 4, "enabled": True,
        }, 201, token)
        send("fleet", "/dev-api/driver-car/bind", {"driverId": driver_id, "vehicleId": car["vehicleId"]},
             200, token, "PUT")
        send("fleet", "/api/fleet/drivers/me/availability", {"online": True}, 200, driver_token, "PUT")
        send("fleet", "/api/fleet/drivers/me/location", {
            "point": {"latitude": 34.25 + index * 0.001, "longitude": 108.95},
            "recordedAt": datetime.now(timezone.utc).isoformat(),
        }, 204, driver_token, "PUT")
        env[f"CONTRACT_{role}_CANDIDATE_DRIVER_ID"] = driver_id
        env[f"CONTRACT_{role}_CANDIDATE_VEHICLE_ID"] = car["vehicleId"]
        if role == "NEAR":
            env["CONTRACT_AUDIT_TARGET_ID"] = driver_id
    if env.get("PLATFORM_KAFKA_ENABLED", "").lower() == "true":
        target = env["CONTRACT_AUDIT_TARGET_ID"]
        request = Request(urls["operations"] + f"/api/operations/admin/audit-logs?targetId={target}",
                          headers={"Authorization": f"Bearer {token}"})
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            with urlopen(request, timeout=3) as response:
                if json.load(response)["items"]:
                    break
            time.sleep(0.25)
        else:
            raise RuntimeError("Operations did not index the seeded driver review audit event")


def run_suites(urls, mailbox):
    fixtures = json.loads((ROOT / "tests/contract/ci-fixtures.json").read_text(encoding="utf-8"))
    env = {**fixtures, **os.environ, "CONTRACT_BASE_URL": urls["gateway"]}
    if not env.get("CONTRACT_AUDIT_FIXTURES"):
        data = (ROOT / "tests/acceptance/audit-fixtures.example.json").read_text(encoding="utf-8")
        audit_fixtures = json.loads(data)
        audit_fixtures["YS-24"]["mailboxFile"] = env.get("IDENTITY_TEST_MAILBOX") or str(mailbox)
        fixture_path = mailbox.with_name("audit-fixtures.json")
        fixture_path.write_text(json.dumps(audit_fixtures), encoding="utf-8")
        env["CONTRACT_AUDIT_FIXTURES"] = str(fixture_path)
    env.update({f"CONTRACT_{name.upper()}_URL": url for name, url in urls.items()})
    if not any(os.environ.get(key) for key in ("IDENTITY_TEST_MAILBOX", "CONTRACT_AUDIT_FIXTURES",
                                               "CONTRACT_AUDIT_PREPARE", "CONTRACT_ADMIN_TOKEN")):
        seed_business_data(urls, mailbox, env)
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
    with TemporaryDirectory() as temp:
        return run_services(Path(temp) / "mailbox.jsonl")


def run_services(mailbox):
    for port in SERVICES.values():
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))
    urls = {name: f"http://127.0.0.1:{port}" for name, port in SERVICES.items()}
    routes = {f"{name.upper()}_SERVICE_URI": url for name, url in urls.items() if name != "gateway"}
    fixture_values = json.loads((ROOT / "tests/contract/ci-fixtures.json").read_text(encoding="utf-8"))
    env = {**os.environ, **routes, "NACOS_ENABLED": "false", "SPRING_PROFILES_ACTIVE": "local",
           "SERVER_ADDRESS": "127.0.0.1"}
    capture_path = os.environ.get("IDENTITY_TEST_MAILBOX")
    if not capture_path and not os.environ.get("CONTRACT_AUDIT_FIXTURES"):
        capture_path = str(mailbox)
    identity_env = {
        "IDENTITY_TEST_MAILBOX": capture_path or "",
        "IDENTITY_STATE_FILE": str(mailbox.with_name("identity.json")),
    }
    if not any(os.environ.get(key) for key in ("IDENTITY_TEST_MAILBOX", "CONTRACT_AUDIT_FIXTURES",
                                               "CONTRACT_AUDIT_PREPARE", "CONTRACT_ADMIN_TOKEN")):
        identity_env["IDENTITY_ADMIN_EMAILS"] = "ci-fleet-admin@example.invalid"
        identity_env["IDENTITY_DRIVER_EMAILS"] = ",".join(
            f"ci-fleet-{role}@example.invalid" for role in ("pending", "near", "far"))
    env.setdefault("FLEET_SERVICE_TOKEN", os.environ.get("CONTRACT_SERVICE_TOKEN", fixture_values["CONTRACT_SERVICE_TOKEN"]))
    processes = {}
    directory = ROOT / "target/api-contract-reports/services"
    directory.mkdir(parents=True, exist_ok=True)
    try:
        for name, port in SERVICES.items():
            jar, = (ROOT / "backend" / name / "target").glob(f"{name}-service-*.jar")
            with (Path(directory) / f"{name}.log").open("wb") as log:
                processes[name] = subprocess.Popen(
                    ["java", "-Xmx256m", "-XX:ActiveProcessorCount=2", "-jar", jar],
                    env={**env, **(identity_env if name == "identity" else {}), "SERVER_PORT": str(port)}, stdout=log, stderr=subprocess.STDOUT)
        wait_for_services(processes, urls)
        return run_suites(urls, mailbox)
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
