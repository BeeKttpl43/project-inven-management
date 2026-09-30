const { defineConfig } = require("@playwright/test");

const port = Number(process.env.BROWSER_TEST_PORT || 4173);
const launchOptions = {};
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) {
  launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
}

module.exports = defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.js",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    headless: true,
    launchOptions,
  },
  webServer: {
    command: "node tests/browser-server.js",
    url: `http://127.0.0.1:${port}/login.html`,
    env: { ...process.env, BROWSER_TEST_PORT: String(port) },
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
  },
});
