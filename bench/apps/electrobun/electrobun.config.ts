import type { ElectrobunConfig } from "electrobun";

export default {
  app: { name: "BenchElectrobun", identifier: "dev.doomed.bench.electrobun", version: "1.0.0" },
  build: {
    mainProcess: "bun",
    bun: { entrypoint: "src/bun/index.ts" },
    // bench/build.ts puts the shared page here.
    copy: { dist: "views/main" },
    mac: { bundleCEF: false },
  },
} satisfies ElectrobunConfig;
