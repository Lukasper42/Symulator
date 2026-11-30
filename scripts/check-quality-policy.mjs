import { readFile } from "node:fs/promises";

const required = [
  ["docs/quality/ENGINEERING-ACCEPTANCE-STANDARD.md", [
    "Symulator Engineering Acceptance Standard",
    "Universal gates for every production change",
    "Domain-specific acceptance criteria and tests",
    "UI, UX and accessibility",
    "3D rendering and visualization",
    "Review and release gates",
    "NASA-STD-7009B",
  ]],
  ["docs/quality/ACCEPTANCE-RECORD-TEMPLATE.md", [
    "Engineering Acceptance Record",
    "Requirements traceability",
    "Verification and validation plan",
    "Quantitative error budget",
    "Acceptance decision",
  ]],
  [".github/PULL_REQUEST_TEMPLATE.md", [
    "Applicable engineering gates",
    "Verification evidence",
    "Physics, numerical and data evidence",
    "UI and visualization evidence",
    "Persistence, security and integration",
    "Merge/release gate",
  ]],
];

let failures = 0;
for (const [path, markers] of required) {
  let content;
  try {
    content = await readFile(path, "utf8");
  } catch (error) {
    console.error("MISSING:", path, error.message);
    failures += 1;
    continue;
  }
  const missing = markers.filter((marker) => !content.includes(marker));
  if (missing.length) {
    console.error("INCOMPLETE:", path, "missing:", missing.join(" | "));
    failures += 1;
  } else {
    console.log("OK:", path);
  }
}
if (failures) {
  console.error("Quality policy check failed:", failures, "file(s) incomplete.");
  process.exitCode = 1;
} else {
  console.log("Acceptance policy artifacts are present and structurally complete.");
  console.log("This check does not evaluate implementation correctness or reviewer completion.");
}
