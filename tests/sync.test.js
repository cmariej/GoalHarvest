import { test } from "node:test";
import assert from "node:assert/strict";
const values = new Map();
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: (key) => values.delete(key),
};
const model = await import("../src/model.js");
const client = await import("../src/sync.js");
let remote = null,
  revision = 0;
globalThis.fetch = async (url, options) => {
  assert.equal(
    url,
    "https://cloud.example.test/remote.php/dav/files/clara/GoalHarvest.json",
  );
  if (options.method === "GET")
    return remote === null
      ? new Response(null, { status: 404 })
      : new Response(JSON.stringify(remote), {
          status: 200,
          headers: { ETag: `"${revision}"` },
        });
  assert.equal(options.method, "PUT");
  if (
    remote === null
      ? options.headers["If-None-Match"] !== "*"
      : options.headers["If-Match"] !== `"${revision}"`
  )
    return new Response(null, { status: 412 });
  remote = JSON.parse(options.body);
  revision++;
  return new Response(null, {
    status: 201,
    headers: { ETag: `"${revision}"` },
  });
};
test("Änderungen werden synchronisiert, fremde Änderungen geladen und Konflikte geschützt", async () => {
  model.data.goals.push({ id: "g", title: "Erstes Ziel", results: [] });
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(remote.goals[0].title, "Erstes Ziel");
  assert.equal(client.syncState().kind, "synced");
  model.data.goals[0].title = "Lokal bearbeitet";
  client.markDirty();
  await client.sync();
  assert.equal(remote.goals[0].title, "Lokal bearbeitet");
  remote.goals[0].title = "Anderes Gerät";
  revision++;
  await client.sync();
  assert.equal(model.data.goals[0].title, "Anderes Gerät");
  model.data.goals[0].title = "Nicht hochgeladen";
  client.markDirty();
  remote.goals[0].title = "Parallel geändert";
  revision++;
  await client.sync();
  assert.equal(client.syncState().kind, "conflict");
  assert.equal(remote.goals[0].title, "Parallel geändert");
  assert.equal(model.data.goals[0].title, "Nicht hochgeladen");
  await client.resolveSync("cloud");
  assert.equal(model.data.goals[0].title, "Parallel geändert");
  client.disconnectSync();
});

test("Netzwerk- und CORS-Fehler zeigen die freizugebende App-Adresse", async () => {
  globalThis.location = { origin: "http://127.0.0.1:4173" };
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "error");
  assert.match(client.syncState().message, /http:\/\/127\.0\.0\.1:4173/);
  assert.match(client.syncState().message, /WebDAV-Freigabe/);
  assert.doesNotMatch(client.syncState().message, /testpasswort/);
  client.disconnectSync();
});
