const express = require("express");
const path = require("node:path");

const app = express();
const publicDirectory = path.resolve(__dirname, "../public");
const port = Number(process.env.BROWSER_TEST_PORT || 4173);

app.use(
  express.static(publicDirectory, {
    setHeaders(response, filePath) {
      if (filePath.endsWith(".html")) {
        response.setHeader("Cache-Control", "no-store");
      }
    },
  }),
);

app.listen(port, "127.0.0.1", () => {
  console.log(`Browser test server listening on http://127.0.0.1:${port}`);
});
