import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../../.github/workflows/orie-postgres-regression.yml", import.meta.url),
  "utf8",
);

const triggerBlock = workflow.match(/^  pull_request:\n((?:    .*\n)*)/m);
assert.ok(triggerBlock, "PostgreSQL regression must run on pull_request events");
assert.doesNotMatch(
  triggerBlock[1],
  /^    branches:/m,
  "stacked security PRs targeting feature branches must receive PostgreSQL regression",
);
assert.match(workflow, /^  workflow_dispatch:$/m,
  "maintainers must retain a manual validation path");

console.log("OADE PostgreSQL PR trigger scope: passed");
