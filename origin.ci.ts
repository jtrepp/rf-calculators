import { origin } from "@origin/ci";

origin({
  on: {
    pull_request: { branches: ["main"] },
    push: { branches: ["main"] },
  },
  jobs: {
    test: {
      image: "node:22",
      inputs: ["**"],
      steps: ["node --version", "node tests/run-tests.mjs"],
    },
  },
});