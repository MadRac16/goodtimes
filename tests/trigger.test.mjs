// Hourly trigger checks: the Cloudflare timer presses "Run workflow"; the GitHub backup skips recent runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dispatch, DISPATCH_URL } from "../trigger/index.js";
import { shouldSkip } from "../collector/run.mjs";

test("trigger presses Run workflow on main with the secret token", async () => {
  let call;
  await dispatch({ GITHUB_TOKEN: "t0k" }, async (url, init) => { call = { url, init }; return new Response(null, { status: 204 }); });
  assert.equal(call.url, DISPATCH_URL);
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers.Authorization, "Bearer t0k");
  assert.deepEqual(JSON.parse(call.init.body), { ref: "main" });
});

test("trigger reports GitHub refusals and a missing secret", async () => {
  await assert.rejects(dispatch({ GITHUB_TOKEN: "x" }, async () => new Response("Bad credentials", { status: 401 })), /401: Bad credentials/);
  await assert.rejects(dispatch({}, fetch), /GITHUB_TOKEN secret is not set/);
});

test("trigger runs hourly at :17; GitHub backup runs at :47 and skips if a run was under 45 min ago", () => {
  assert.match(readFileSync(new URL("../trigger/wrangler.toml", import.meta.url), "utf8"), /crons = \["17 \* \* \* \*"\]/);
  const wf = readFileSync(new URL("../.github/workflows/collect.yml", import.meta.url), "utf8");
  assert.match(wf, /cron: "47 \* \* \* \*"/);
  assert.match(wf, /--skip-if-recent 45/);
  const now = new Date("2027-01-02T10:47:00Z");
  assert.equal(shouldSkip("2027-01-02T10:17:30Z", now, 45), true);
  assert.equal(shouldSkip("2027-01-02T09:17:30Z", now, 45), false);
  assert.equal(shouldSkip(null, now, 45), false);
});

test("no token or key is written in any trigger or workflow file", () => {
  for (const f of ["../trigger/index.js", "../trigger/wrangler.toml", "../.github/workflows/collect.yml"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_/);
  }
});
