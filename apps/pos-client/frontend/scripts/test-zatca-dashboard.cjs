// Runs the pure domain specs with the project's existing Jasmine + TypeScript dependencies.
// No browser, network access, bundler, or generated files are needed.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const jasmineCore = require("jasmine-core");
const jasmine = jasmineCore.core(jasmineCore);
const env = jasmine.getEnv();
Object.assign(globalThis, jasmineCore.interface(jasmine, env));
const directory = path.resolve(
  __dirname,
  "../src/app/features/zatca/dashboard",
);
require.extensions[".ts"] = (module, filename) => {
  if (!filename.startsWith(directory + path.sep))
    throw new Error("Only dashboard domain files may be loaded.");
  const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  module._compile(result.outputText, filename);
};
let total = 0;
let failed = 0;
env.addReporter({
  specDone(result) {
    total++;
    if (result.status === "failed") {
      failed++;
      console.error(`FAIL: ${result.fullName}`);
      for (const failure of result.failedExpectations)
        console.error(failure.message);
    }
  },
  jasmineDone(result) {
    console.log(
      `${total} dashboard specs, ${failed} failures (${result.overallStatus}).`,
    );
    for (const failure of result.failedExpectations || [])
      console.error(failure.message);
    process.exitCode = result.overallStatus === "passed" ? 0 : 1;
  },
});
env.configure({ random: false });
require(path.join(directory, "zatca-dashboard.aggregate.spec.ts"));
require(path.join(directory, "zatca-dashboard.documents.spec.ts"));
env.execute();
