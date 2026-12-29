import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createClient } from "@supabase/supabase-js";
import { describeReadError, retryReadOnce } from "../lib/supabase/retry-read.js";

// Local stand-in for Supabase that handles each request with the next handler.
async function withServer(handlers, run) {
  let calls = 0;
  const server = http.createServer((req, res) => {
    const handler = handlers[Math.min(calls, handlers.length - 1)];
    calls += 1;
    handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const client = createClient(`http://127.0.0.1:${server.address().port}`, "test-key", {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  try {
    await run(() => client.from("game_sessions").select("game_slug"), () => calls);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const drop = (req) => req.socket.destroy();
const reply = (status, body) => (req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

test("a dropped connection is retried and recovers", async () => {
  await withServer([drop, reply(200, [{ game_slug: "a" }])], async (query, calls) => {
    const { data, error } = await retryReadOnce(query);
    assert.equal(error, null);
    assert.deepEqual(data, [{ game_slug: "a" }]);
    assert.equal(calls(), 2);
  });
});

test("a second dropped connection gives up and names the cause", async () => {
  await withServer([drop], async (query, calls) => {
    const { error } = await retryReadOnce(query);
    assert.equal(calls(), 2);
    assert.match(describeReadError(error), /^TypeError: fetch failed \(.+\)$/);
  });
});

test("a database error is not retried", async () => {
  await withServer([reply(400, { message: "bad column" })], async (query, calls) => {
    const { error } = await retryReadOnce(query);
    assert.equal(calls(), 1);
    assert.equal(describeReadError(error), "bad column");
  });
});
