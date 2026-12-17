import test from "node:test";
import assert from "node:assert/strict";
import { closeDatabase, connectDatabase, isDatabaseReady } from "../src/config/database.js";

test("connects with the configured MongoDB URI and reports ready state", async () => {
  let connectedUri;
  const client = {
    connection: { readyState: 1 },
    connect: async (uri) => { connectedUri = uri; },
    disconnect: async () => {},
  };

  const connection = await connectDatabase("mongodb://localhost/nexora", client);
  assert.equal(connectedUri, "mongodb://localhost/nexora");
  assert.equal(connection, client.connection);
  assert.equal(isDatabaseReady(client), true);
});

test("does not disconnect an already disconnected MongoDB client", async () => {
  let disconnectCalls = 0;
  const client = {
    connection: { readyState: 0 },
    disconnect: async () => { disconnectCalls += 1; },
  };

  await closeDatabase(client);
  assert.equal(disconnectCalls, 0);
  assert.equal(isDatabaseReady(client), false);
});

