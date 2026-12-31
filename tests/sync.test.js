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
  legacy = null,
  revision = 0,
  omitNextPutEtag = false,
  failAfterPut = false,
  concurrentRemote = null,
  migrationCompetitor = null,
  failMoveStatus = null,
  legacyAfterCopy = null;
globalThis.fetch = async (url, options) => {
  const root = "https://cloud.example.test/remote.php/dav/files/clara/";
  assert.ok(url.startsWith(root));
  const path = url.slice(root.length);
  if (options.method === "MKCOL") {
    assert.ok(["GoalHarvest", "GoalHarvest/data"].includes(path));
    return new Response(null, { status: 201 });
  }
  if (options.method === "MOVE") {
    assert.equal(path, "GoalHarvest.json");
    assert.equal(
      options.headers.Destination,
      `${root}GoalHarvest/data/GoalHarvest.json`,
    );
    assert.equal(options.headers.Overwrite, "F");
    assert.equal(options.headers["If-Match"], `"${revision}"`);
    if (failMoveStatus) {
      const status = failMoveStatus;
      failMoveStatus = null;
      return new Response(null, { status });
    }
    if (migrationCompetitor) {
      remote = migrationCompetitor;
      migrationCompetitor = null;
      revision++;
      return new Response(null, { status: 412 });
    }
    if (remote || !legacy) return new Response(null, { status: 412 });
    remote = legacy;
    legacy = null;
    revision++;
    return new Response(null, { status: 201 });
  }
  if (options.method === "GET") {
    assert.ok(
      ["GoalHarvest/data/GoalHarvest.json", "GoalHarvest.json"].includes(path),
    );
    const file = path === "GoalHarvest.json" ? legacy : remote;
    return file === null
      ? new Response(null, { status: 404 })
      : new Response(JSON.stringify(file), {
          status: 200,
          headers: { ETag: `"${revision}"` },
        });
  }
  assert.equal(options.method, "PUT");
  assert.equal(path, "GoalHarvest/data/GoalHarvest.json");
  if (concurrentRemote) {
    remote = concurrentRemote;
    concurrentRemote = null;
    revision++;
    return new Response(null, { status: 412 });
  }
  if (
    remote === null
      ? options.headers["If-None-Match"] !== "*"
      : options.headers["If-Match"] !== `"${revision}"`
  )
    return new Response(null, { status: 412 });
  remote = JSON.parse(options.body);
  revision++;
  if (legacyAfterCopy && options.headers["If-None-Match"] === "*") {
    legacy = legacyAfterCopy;
    legacyAfterCopy = null;
    revision++;
  }
  if (failAfterPut) {
    failAfterPut = false;
    throw new TypeError("Connection lost after write");
  }
  if (omitNextPutEtag) {
    omitNextPutEtag = false;
    return new Response(null, { status: 201 });
  }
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
  model.data.taskOrder = [{ goalId: "g", taskId: "a" }];
  client.markDirty();
  await client.sync();
  assert.equal(remote.goals[0].title, "Lokal bearbeitet");
  assert.deepEqual(remote.taskOrder, [{ goalId: "g", taskId: "a" }]);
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
  assert.deepEqual(client.syncState().local.titles, ["Nicht hochgeladen"]);
  assert.deepEqual(client.syncState().cloud.titles, ["Parallel geändert"]);
  await client.resolveSync("cloud");
  assert.equal(model.data.goals[0].title, "Parallel geändert");
  assert.ok(Number.isFinite(Date.parse(remote.updatedAt)));
  assert.equal(model.data.updatedAt, remote.updatedAt);
  client.disconnectSync();
});

test("Einmalige Wahl des lokalen Altstands versieht beide Seiten mit einer Änderungszeit", async () => {
  model.setData({
    version: 1,
    goals: [{ id: "local", title: "Mein Ziel", tasks: [], results: [] }],
  });
  remote = {
    version: 1,
    goals: [{ id: "cloud", title: "Älterer Stand", tasks: [], results: [] }],
  };
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "conflict");
  assert.equal(remote.goals[0].title, "Älterer Stand");
  await client.resolveSync("local");
  assert.equal(remote.goals[0].title, "Mein Ziel");
  assert.ok(Number.isFinite(Date.parse(remote.updatedAt)));
  assert.equal(model.data.updatedAt, remote.updatedAt);
  await client.sync();
  assert.equal(client.syncState().kind, "synced");
  client.disconnectSync();
});

test("Konfliktvergleich zeigt die aktuellen Werte beider Altstände", async () => {
  const result = (value) => ({
    id: "r",
    title: "Gewicht",
    start: 100,
    target: 80,
    unit: "kg",
    history: [{ id: "h", date: "2026-01-01", value }],
    tasks: [],
  });
  model.setData({
    version: 1,
    goals: [{ id: "g", title: "Abnehmen", tasks: [], results: [result(90)] }],
  });
  remote = {
    version: 1,
    goals: [{ id: "g", title: "Abnehmen", tasks: [], results: [result(92)] }],
  };
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "conflict");
  assert.equal(client.syncState().local.items[0].results[0].value, 90);
  assert.equal(client.syncState().cloud.items[0].results[0].value, 92);
  globalThis.document = { querySelector: () => ({}) };
  const { syncPanel } = await import("../src/view.js");
  assert.match(syncPanel(), /Gewicht: 90 kg/);
  assert.match(syncPanel(), /Gewicht: 92 kg/);
  client.disconnectSync();
});

test("Bei gescheitertem Verschieben wird sicher kopiert und die alte Datei behalten", async () => {
  model.setData({ version: 1, goals: [] });
  remote = null;
  legacy = {
    version: 1,
    goals: [{ id: "g", title: "Altbestand", results: [], tasks: [] }],
  };
  failMoveStatus = 412;
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "synced");
  assert.equal(legacy.goals[0].title, "Altbestand");
  assert.equal(remote.goals[0].title, "Altbestand");
  assert.equal(model.data.goals[0].title, "Altbestand");
  assert.equal(
    JSON.parse(values.get("goalharvest-nextcloud-v1")).migrationPending,
    undefined,
  );
  client.disconnectSync();
  legacy = null;
});

test("Unterbrochene Kopie wird erneut überprüft, ohne die alte Datei zu löschen", async () => {
  model.setData({ version: 1, goals: [] });
  remote = null;
  legacy = {
    version: 1,
    goals: [{ id: "g", title: "Altbestand", results: [], tasks: [] }],
  };
  failMoveStatus = 412;
  failAfterPut = true;
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "error");
  assert.ok(legacy && remote);
  await client.sync();
  assert.equal(client.syncState().kind, "synced");
  assert.equal(model.data.goals[0].title, "Altbestand");
  assert.equal(
    JSON.parse(values.get("goalharvest-nextcloud-v1")).migrationPending,
    undefined,
  );
  client.disconnectSync();
  legacy = null;
});

test("Gleichzeitig geänderter Altbestand ohne Zeitstempel wird nicht überschrieben", async () => {
  model.setData({ version: 1, goals: [] });
  remote = null;
  legacy = {
    version: 1,
    goals: [{ id: "g", title: "Vorher", results: [], tasks: [] }],
  };
  legacyAfterCopy = {
    version: 1,
    goals: [{ id: "g", title: "Zeitgleich", results: [], tasks: [] }],
  };
  failMoveStatus = 412;
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "error");
  assert.equal(legacy.goals[0].title, "Zeitgleich");
  assert.equal(remote.goals[0].title, "Vorher");
  assert.equal(
    JSON.parse(values.get("goalharvest-nextcloud-v1")).migrationPending,
    true,
  );
  await client.sync();
  assert.equal(client.syncState().kind, "error");
  assert.equal(legacy.goals[0].title, "Zeitgleich");
  assert.equal(remote.goals[0].title, "Vorher");
  client.disconnectSync();
  legacy = null;
});

test("Neuester Zeitstempel gewinnt in beide Richtungen und gleiche Daten verursachen keinen Konflikt", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-01-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
  };
  model.setData(initial);
  remote = structuredClone(initial);
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  model.data.goals[0].title = "Lokal neuer";
  model.data.updatedAt = "2026-01-03T10:00:00.000Z";
  client.markDirty();
  remote.goals[0].title = "Cloud älter";
  remote.updatedAt = "2026-01-02T10:00:00.000Z";
  revision++;
  omitNextPutEtag = true;
  await client.sync();
  assert.equal(remote.goals[0].title, "Lokal neuer");
  assert.equal(client.syncState().kind, "synced");
  model.data.goals[0].title = "Lokale Änderung";
  model.data.updatedAt = "2026-01-04T10:00:00.000Z";
  client.markDirty();
  remote.goals[0].title = "Cloud neuer";
  remote.updatedAt = "2026-01-05T10:00:00.000Z";
  revision++;
  await client.sync();
  assert.equal(model.data.goals[0].title, "Cloud neuer");
  assert.equal(client.syncState().kind, "synced");
  remote = {
    goals: structuredClone(remote.goals),
    updatedAt: remote.updatedAt,
    version: 1,
  };
  revision++;
  client.markDirty();
  const before = revision;
  await client.sync();
  assert.equal(revision, before);
  assert.equal(client.syncState().kind, "synced");
  client.disconnectSync();
});

test("Bisherige Datei wird ohne Überschreiben in den neuen Ordner verschoben", async () => {
  model.setData({ version: 1, goals: [] });
  remote = null;
  legacy = {
    version: 1,
    updatedAt: "2026-02-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Vorhanden", results: [], tasks: [] }],
  };
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(legacy, null);
  assert.equal(remote.goals[0].title, "Vorhanden");
  assert.equal(model.data.goals[0].title, "Vorhanden");
  assert.equal(client.syncState().kind, "synced");
  client.disconnectSync();
});

test("Gleichzeitige Cloud-Änderung wird nach Versionskonflikt erneut verglichen", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Start", results: [], tasks: [] }],
  };
  remote = structuredClone(initial);
  model.setData(initial);
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  model.data.goals[0].title = "Lokal";
  model.data.updatedAt = "2026-03-02T10:00:00.000Z";
  client.markDirty();
  concurrentRemote = {
    version: 1,
    updatedAt: "2026-03-03T10:00:00.000Z",
    goals: [{ id: "g", title: "Zeitgleich neuer", results: [], tasks: [] }],
  };
  await client.sync();
  assert.equal(model.data.goals[0].title, "Zeitgleich neuer");
  assert.equal(client.syncState().kind, "synced");
  client.disconnectSync();
});

test("Unterbrochene Antwort nach erfolgreichem Speichern verursacht keinen Scheinkonflikt", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Start", results: [], tasks: [] }],
  };
  remote = structuredClone(initial);
  model.setData(initial);
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  model.data.goals[0].title = "Gespeichert";
  model.data.updatedAt = "2026-03-02T10:00:00.000Z";
  client.markDirty();
  failAfterPut = true;
  await client.sync();
  assert.equal(remote.goals[0].title, "Gespeichert");
  assert.equal(client.syncState().kind, "error");
  await client.sync();
  assert.equal(client.syncState().kind, "synced");
  assert.equal(remote.goals[0].title, "Gespeichert");
  client.disconnectSync();
});

test("Gleicher Inhalt ohne Zeitstempel wird nachträglich ohne Konflikt aktualisiert", async () => {
  const base = {
    version: 1,
    goals: [{ id: "g", title: "Unverändert", results: [], tasks: [] }],
  };
  remote = structuredClone(base);
  model.setData({ ...base, updatedAt: "2026-04-01T10:00:00.000Z" });
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(remote.updatedAt, "2026-04-01T10:00:00.000Z");
  assert.equal(client.syncState().kind, "synced");
  client.disconnectSync();
});

test("Eine neue Änderung startet nach einem alten Konflikt den Abgleich erneut", async () => {
  model.setData({
    version: 1,
    goals: [{ id: "local", title: "Lokal", tasks: [], results: [] }],
  });
  remote = {
    version: 1,
    goals: [{ id: "cloud", title: "Cloud", tasks: [], results: [] }],
  };
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(client.syncState().kind, "conflict");
  model.data.updatedAt = "2026-04-02T10:00:00.000Z";
  remote.updatedAt = "2026-04-01T10:00:00.000Z";
  revision++;
  client.markDirty();
  await client.sync();
  assert.equal(client.syncState().kind, "synced");
  assert.equal(remote.goals[0].title, "Lokal");
  client.disconnectSync();
});

test("Beim gleichzeitigen Umzug wird die andere Zieldatei nicht überschrieben", async () => {
  model.setData({ version: 1, goals: [] });
  remote = null;
  legacy = {
    version: 1,
    updatedAt: "2026-01-01T10:00:00.000Z",
    goals: [{ id: "old", title: "Alt", results: [], tasks: [] }],
  };
  migrationCompetitor = {
    version: 1,
    updatedAt: "2026-02-01T10:00:00.000Z",
    goals: [{ id: "new", title: "Neuer", results: [], tasks: [] }],
  };
  revision++;
  await client.connectSync(
    "https://cloud.example.test",
    "clara",
    "testpasswort",
  );
  assert.equal(legacy.goals[0].title, "Alt");
  assert.equal(remote.goals[0].title, "Neuer");
  assert.equal(model.data.goals[0].title, "Neuer");
  client.disconnectSync();
  legacy = null;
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
