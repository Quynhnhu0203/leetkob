// Proves the checker image reaches the model host through HTTPS_PROXY, as in the marking run
// ("What we run when marking", step 3: no network except a proxy to the model host).
// Starts a fake proxy that records CONNECT requests and refuses them, runs the image's Node with
// HTTPS_PROXY pointing at it, and exits 0 only if the proxy saw a CONNECT to the model host.
//
//   node tools/proxy-probe.mjs <image>
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const image = process.argv[2] ?? "leetkob-checker";
const MODEL_HOST = "generativelanguage.googleapis.com:443";
const seen = [];

const proxy = http.createServer((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  res.writeHead(403).end();
});
proxy.on("connect", (req, socket) => {
  seen.push(`CONNECT ${req.url}`);
  socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
});
await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const { port } = proxy.address();

const probe = `fetch("https://${MODEL_HOST.replace(":443", "")}/v1beta/models")
  .then((r) => console.log("status", r.status))
  .catch((e) => console.log("refused as expected:", e.cause?.message ?? e.message))`;

const run = promisify(execFile);
const result = await run(
  "docker",
  [
    "run",
    "--rm",
    "--network",
    "host",
    "-e",
    `HTTPS_PROXY=http://127.0.0.1:${port}`,
    "--entrypoint",
    "node",
    image,
    "-e",
    probe,
  ],
  { encoding: "utf8", timeout: 60_000 },
).catch((err) => err);
proxy.close();

console.log("image said:", (result.stdout ?? "").trim());
console.log("proxy saw:", seen);
if (!seen.includes(`CONNECT ${MODEL_HOST}`)) {
  console.error(`::error::the checker image did not go through HTTPS_PROXY to ${MODEL_HOST}`);
  process.exit(1);
}
console.log(`OK: the checker image reaches ${MODEL_HOST} through HTTPS_PROXY`);
