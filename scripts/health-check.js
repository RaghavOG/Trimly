const { execSync } = require("node:child_process");

async function checkReady(name, url) {
  process.stdout.write(`Checking ${name} -> ${url}\n`);
  try {
    const resp = await fetch(url, { method: "GET" });
    if (resp.ok) {
      process.stdout.write(`  OK (${resp.status})\n`);
      return true;
    }
    process.stdout.write(`  NOT OK (${resp.status})\n`);
    return false;
  } catch (err) {
    process.stdout.write(`  FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
    return false;
  }
}

async function main() {
  process.stdout.write("docker compose ps (container health state):\n");
  try {
    execSync("docker compose ps", { stdio: "inherit" });
  } catch {
    // continue with HTTP readiness checks
  }

  const checks = [
    ["id-service", "http://localhost:3003/readyz"],
    ["api-service", "http://localhost:3001/readyz"],
    ["redirect-service", "http://localhost:3002/readyz"],
    ["analytics-service", "http://localhost:3004/readyz"],
  ];

  let ok = true;
  for (const [name, url] of checks) {
    // eslint-disable-next-line no-await-in-loop
    const pass = await checkReady(name, url);
    ok = ok && pass;
  }

  if (!ok) {
    process.stdout.write("One or more services are NOT ready.\n");
    process.exit(1);
  }
  process.stdout.write("All services reported ready.\n");
}

main().catch((err) => {
  process.stderr.write(`health-check failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});

