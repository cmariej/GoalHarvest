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

test("Ein fehlgeschlagener Upload bleibt sichtbar und kann wiederholt werden", async () => {
  model.setData({ version: 1, goals: [{ id: "local", title: "Lokal", tasks: [], results: [] }] });
  remote = { version: 1, goals: [{ id: "cloud", title: "Cloud", tasks: [], results: [] }] };
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  assert.equal(client.syncState().kind, "conflict");
  const normalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (options.method === "PUT") throw new TypeError("Failed to fetch");
    return normalFetch(url, options);
  };
  try {
    await client.resolveSync("local");
    assert.equal(client.syncState().kind, "conflict");
    assert.match(client.syncState().message, /Verbindung fehlgeschlagen/);
    assert.equal(client.syncState().local.titles[0], "Lokal");
    assert.equal(client.syncState().cloud.titles[0], "Cloud");
    assert.equal(remote.goals[0].title, "Cloud");
  } finally {
    globalThis.fetch = normalFetch;
  }
  await client.resolveSync("local");
  assert.equal(client.syncState().kind, "synced");
  assert.equal(remote.goals[0].title, "Lokal");
  client.disconnectSync();
});

test("Manuelle Auswahl überschreibt keinen inzwischen geänderten Cloud-Stand", async () => {
  model.setData({ version: 1, goals: [{ id: "local", title: "Lokal", tasks: [], results: [] }] });
  remote = { version: 1, goals: [{ id: "cloud", title: "Cloud", tasks: [], results: [] }] };
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  assert.equal(client.syncState().kind, "conflict");
  remote.goals[0].title = "Zwischenzeitlich geändert";
  revision++;
  await client.resolveSync("local");
  assert.equal(client.syncState().kind, "conflict");
  assert.match(client.syncState().message, /nochmals prüfen/);
  assert.equal(client.syncState().cloud.titles[0], "Zwischenzeitlich geändert");
  assert.equal(remote.goals[0].title, "Zwischenzeitlich geändert");
  await client.resolveSync("local");
  assert.equal(remote.goals[0].title, "Lokal");
  client.disconnectSync();
});

test("Verlorene Upload-Antwort nach Konfliktlösung wird beim Wiederholen erkannt", async () => {
  model.setData({ version: 1, goals: [{ id: "local", title: "Lokal", tasks: [], results: [] }] });
  remote = { version: 1, goals: [{ id: "cloud", title: "Cloud", tasks: [], results: [] }] };
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  failAfterPut = true;
  await client.resolveSync("local");
  assert.equal(client.syncState().kind, "conflict");
  assert.equal(remote.goals[0].title, "Lokal");
  await client.resolveSync("local");
  assert.equal(client.syncState().kind, "synced");
  client.disconnectSync();
});

test("Änderungen während eines Uploads bleiben vorgemerkt", async () => {
  const initial = { version: 1, updatedAt: "2026-03-01T10:00:00.000Z", goals: [{ id: "g", title: "Start", tasks: [], results: [] }] };
  model.setData(initial);
  remote = structuredClone(initial);
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  model.data.goals[0].title = "Erste Änderung";
  model.data.updatedAt = "2026-03-02T10:00:00.000Z";
  client.markDirty();
  const normalFetch = globalThis.fetch;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let started;
  const putStarted = new Promise((resolve) => { started = resolve; });
  globalThis.fetch = async (url, options) => {
    if (options.method === "PUT") {
      started();
      await gate;
    }
    return normalFetch(url, options);
  };
  try {
    const pending = client.sync();
    await putStarted;
    model.data.goals[0].title = "Zweite Änderung";
    model.data.updatedAt = "2026-03-03T10:00:00.000Z";
    client.markDirty();
    release();
    await pending;
    assert.equal(remote.goals[0].title, "Erste Änderung");
    assert.match(client.syncState().message, /Weitere Änderungen/);
  } finally {
    release();
    globalThis.fetch = normalFetch;
  }
  await client.sync();
  assert.equal(remote.goals[0].title, "Zweite Änderung");
  client.disconnectSync();
});

test("Gelöschte Cloud-Datei wird nicht durch eine veraltete Datei ersetzt", async () => {
  const initial = { version: 1, updatedAt: "2026-03-01T10:00:00.000Z", goals: [{ id: "g", title: "Aktuell", tasks: [], results: [] }] };
  model.setData(initial);
  remote = structuredClone(initial);
  legacy = null;
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  remote = null;
  legacy = { version: 1, goals: [{ id: "old", title: "Veraltet", tasks: [], results: [] }] };
  revision++;
  await client.sync();
  assert.equal(client.syncState().kind, "conflict");
  assert.equal(remote, null);
  assert.equal(legacy.goals[0].title, "Veraltet");
  assert.equal(model.data.goals[0].title, "Aktuell");
  await client.resolveSync("local");
  assert.equal(remote.goals[0].title, "Aktuell");
  assert.equal(legacy.goals[0].title, "Veraltet");
  client.disconnectSync();
  legacy = null;
});

test("Beim Wiederherstellen werden fehlende Cloud-Ordner angelegt", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Mein Ziel", tasks: [], results: [] }],
  };
  model.setData(initial);
  remote = structuredClone(initial);
  legacy = null;
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  remote = null;
  revision++;
  await client.sync();
  assert.equal(client.syncState().kind, "conflict");

  const originalFetch = globalThis.fetch;
  const folders = [];
  globalThis.fetch = async (url, options) => {
    if (options.method === "MKCOL") folders.push(new URL(url).pathname);
    if (options.method === "PUT" && folders.length !== 2)
      return new Response(null, { status: 404 });
    return originalFetch(url, options);
  };
  try {
    await client.resolveSync("local");
    assert.deepEqual(folders.map((path) => path.split("/clara/")[1]), [
      "GoalHarvest",
      "GoalHarvest/data",
    ]);
    assert.equal(client.syncState().kind, "synced");
    assert.equal(remote.goals[0].title, "Mein Ziel");
  } finally {
    globalThis.fetch = originalFetch;
    client.disconnectSync();
  }
});

test("Eine beim Wiederherstellen neu angelegte Datei wird nicht überschrieben", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Lokal", tasks: [], results: [] }],
  };
  model.setData(initial);
  remote = structuredClone(initial);
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  remote = null;
  revision++;
  await client.sync();
  concurrentRemote = {
    version: 1,
    goals: [{ id: "other", title: "Anderes Gerät", tasks: [], results: [] }],
  };
  await client.resolveSync("local");
  assert.equal(client.syncState().kind, "conflict");
  assert.equal(remote.goals[0].title, "Anderes Gerät");
  assert.equal(model.data.goals[0].title, "Lokal");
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

for (const status of [409, 412]) {
  test(`HTTP ${status} ohne geänderte Datei wird nicht als gleichzeitige Änderung ausgegeben`, async () => {
    const initial = {
      version: 1,
      updatedAt: "2026-03-01T10:00:00.000Z",
      goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
    };
    remote = structuredClone(initial);
    model.setData(initial);
    revision++;
    await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
    model.data.goals[0].tasks.push({ id: "t", text: "Neue Aufgabe", done: false });
    model.data.updatedAt = "2026-03-02T10:00:00.000Z";
    client.markDirty();
    const originalFetch = globalThis.fetch;
    let attempts = 0;
    globalThis.fetch = async (url, options) => {
      if (options.method === "PUT") {
        attempts++;
        return new Response(null, { status });
      }
      return originalFetch(url, options);
    };
    try {
      await client.sync();
      assert.equal(attempts, 1);
      assert.equal(client.syncState().kind, "error");
      assert.match(client.syncState().message, new RegExp(`HTTP ${status}`));
      assert.match(client.syncState().message, /Dateiversion nicht geändert/);
      assert.equal(model.data.goals[0].tasks[0].text, "Neue Aufgabe");
      assert.deepEqual(remote.goals[0].tasks, []);
    } finally {
      globalThis.fetch = originalFetch;
      client.disconnectSync();
    }
  });
}

for (const encoding of ["gzip", "br"]) {
  test(`Komprimierter ${encoding}-ETag funktioniert beim bedingten Upload`, async () => {
    const initial = {
      version: 1,
      updatedAt: "2026-03-01T10:00:00.000Z",
      goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
    };
    remote = structuredClone(initial);
    model.setData(initial);
    revision++;
    const originalFetch = globalThis.fetch;
    const writtenTags = [];
    globalThis.fetch = async (url, options) => {
      if (options.method === "PUT") writtenTags.push(options.headers["If-Match"]);
      const response = await originalFetch(url, options);
      if (options.method === "GET" && response.ok) {
        const headers = new Headers(response.headers);
        headers.set("ETag", headers.get("ETag").replace(/"$/, `-${encoding}"`));
        return new Response(await response.text(), { status: 200, headers });
      }
      return response;
    };
    try {
      await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
      model.data.goals[0].tasks.push({ id: "t", text: "Aufgabe", done: false });
      model.data.updatedAt = "2026-03-02T10:00:00.000Z";
      client.markDirty();
      await client.sync();
      assert.equal(client.syncState().kind, "synced");
      assert.equal(remote.goals[0].tasks[0].text, "Aufgabe");
      assert.match(writtenTags[0], new RegExp(`-${encoding}"$`));
      assert.equal(writtenTags[1], writtenTags[0].replace(`-${encoding}"`, '"'));
    } finally {
      globalThis.fetch = originalFetch;
      client.disconnectSync();
    }
  });
}

test("Komprimierungs-Fallback überschreibt keine zwischenzeitlich geänderte Datei", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
  };
  remote = structuredClone(initial);
  model.setData(initial);
  revision++;
  const originalFetch = globalThis.fetch;
  let modified = false;
  globalThis.fetch = async (url, options) => {
    if (options.method === "PUT" && !options.headers["If-Match"]?.includes("-gzip") && !modified) {
      modified = true;
      remote = { ...structuredClone(initial), updatedAt: "2026-03-03T10:00:00.000Z" };
      remote.goals[0].title = "Anderes Gerät";
      revision++;
    }
    const response = await originalFetch(url, options);
    if (options.method === "GET" && response.ok) {
      const headers = new Headers(response.headers);
      headers.set("ETag", headers.get("ETag").replace(/"$/, '-gzip"'));
      return new Response(await response.text(), { status: 200, headers });
    }
    return response;
  };
  try {
    await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
    model.data.goals[0].title = "Lokal";
    model.data.updatedAt = "2026-03-02T10:00:00.000Z";
    client.markDirty();
    await client.sync();
    assert.equal(remote.goals[0].title, "Anderes Gerät");
    assert.equal(model.data.goals[0].title, "Anderes Gerät");
  } finally {
    globalThis.fetch = originalFetch;
    client.disconnectSync();
  }
});

test("Eine durch Nextcloud gesperrte Datei wird verständlich angezeigt", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
  };
  remote = structuredClone(initial);
  model.setData(initial);
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  model.data.goals[0].tasks.push({ id: "t", text: "Aufgabe", done: false });
  model.data.updatedAt = "2026-03-02T10:00:00.000Z";
  client.markDirty();
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  let retryScheduled = false;
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay === 15000) retryScheduled = true;
    return originalSetTimeout(callback, delay, ...args);
  };
  globalThis.fetch = async (url, options) =>
    options.method === "PUT" ? new Response(null, { status: 423 }) : originalFetch(url, options);
  try {
    await client.sync();
    assert.equal(client.syncState().kind, "waiting");
    assert.equal(retryScheduled, true);
    assert.match(client.syncState().message, /Dateisperre/);
    assert.match(client.syncState().message, /automatisch erneut/);
    assert.doesNotMatch(client.syncState().message, /Sperre durch Text/);
    assert.equal(model.data.goals[0].tasks[0].text, "Aufgabe");
    assert.equal(remote.goals[0].tasks.length, 0);
    globalThis.fetch = originalFetch;
    await client.sync();
    assert.equal(client.syncState().kind, "synced");
    assert.equal(remote.goals[0].tasks[0].text, "Aufgabe");
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
    client.disconnectSync();
  }
});

test("Eine bestätigte Text-Sperre wird anhand der Nextcloud-Eigenschaften angezeigt", async () => {
  const initial = {
    version: 1,
    updatedAt: "2026-03-01T10:00:00.000Z",
    goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
  };
  remote = structuredClone(initial);
  model.setData(initial);
  revision++;
  await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
  model.data.goals[0].tasks.push({ id: "t", text: "Aufgabe", done: false });
  model.data.updatedAt = "2026-03-02T10:00:00.000Z";
  client.markDirty();
  const originalFetch = globalThis.fetch;
  const originalParser = globalThis.DOMParser;
  globalThis.DOMParser = class {
    parseFromString() {
      const values = { lock: "1", "lock-owner-type": "1", "lock-owner-editor": "text" };
      return { getElementsByTagNameNS: (_, name) => values[name] ? [{ textContent: values[name] }] : [] };
    }
  };
  globalThis.fetch = async (url, options) => {
    if (options.method === "PUT") return new Response(null, { status: 423 });
    if (options.method === "PROPFIND") return new Response("<response/>", { status: 207 });
    return originalFetch(url, options);
  };
  try {
    await client.sync();
    assert.match(client.syncState().message, /Sperre durch Text/);
    assert.equal(model.data.goals[0].tasks[0].text, "Aufgabe");
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.DOMParser = originalParser;
    client.disconnectSync();
  }
});

for (const missing of [false, true]) {
  test(`Erfolgreicher Upload mit ${missing ? "fehlender" : "abweichender"} Datei wird korrekt gemeldet`, async () => {
    const initial = {
      version: 1,
      updatedAt: "2026-03-01T10:00:00.000Z",
      goals: [{ id: "g", title: "Start", tasks: [], results: [] }],
    };
    model.setData(initial);
    remote = structuredClone(initial);
    revision++;
    await client.connectSync("https://cloud.example.test", "clara", "testpasswort");
    model.data.goals[0].tasks.push({ id: "t", text: "Aufgabe", done: false });
    model.data.updatedAt = "2026-03-02T10:00:00.000Z";
    client.markDirty();
    const originalFetch = globalThis.fetch;
    let afterPut = false;
    globalThis.fetch = async (url, options) => {
      if (options.method === "PUT") {
        afterPut = true;
        return new Response(null, { status: 201 });
      }
      if (afterPut && options.method === "GET") {
        afterPut = false;
        if (missing) return new Response(null, { status: 404 });
      }
      return originalFetch(url, options);
    };
    try {
      await client.sync();
      assert.equal(client.syncState().kind, "error");
      assert.match(client.syncState().message, /HTTP 201/);
      assert.match(client.syncState().message, missing ? /nicht auffindbar/ : /andere Daten/);
      assert.equal(model.data.goals[0].tasks[0].text, "Aufgabe");
    } finally {
      globalThis.fetch = originalFetch;
      client.disconnectSync();
    }
  });
}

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
