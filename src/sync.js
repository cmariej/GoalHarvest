import {
  data,
  setData,
  persist,
  valid,
  normalizeData,
  touchData,
  latest,
} from "./model.js";

const CONFIG_KEY = "goalharvest-nextcloud-v1";
let config = readConfig();
let running = false;
let timer;
let state = {
  kind: config ? "waiting" : "disconnected",
  message: config ? "Warte auf Synchronisation …" : "Nicht verbunden",
};
let onChange = () => {};
let isEditing = () => false;

function readConfig() {
  try {
    return JSON.parse(localStorage.getItem(CONFIG_KEY));
  } catch {
    return null;
  }
}
function storeConfig() {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}
function setState(kind, message, details = {}) {
  state = { kind, message, ...details };
  onChange(false);
}
function conflictDetails(remote) {
  const describe = (value) => ({
    goals: value.goals.length,
    criteria: value.goals.reduce(
      (count, goal) => count + goal.results.length,
      0,
    ),
    titles: value.goals.slice(0, 3).map((goal) => goal.title),
    items: value.goals.slice(0, 3).map((goal) => ({
      title: goal.title,
      results: goal.results.slice(0, 2).map((result) => ({
        title: result.title,
        value: latest(result),
        unit: result.unit,
      })),
      remaining: Math.max(0, goal.results.length - 2),
    })),
    updatedAt: value.updatedAt || null,
  });
  return {
    local: describe(data),
    cloud: remote?.exists ? describe(remote.data) : null,
    cloudEtag: remote?.etag ?? null,
    localSnapshot: JSON.stringify(data),
  };
}
export function syncState() {
  return state;
}
export function syncConfigured() {
  return Boolean(config);
}
export function syncSettings() {
  return config ? { url: config.url, username: config.username } : null;
}
export function setupSyncCallbacks(changed, editing) {
  onChange = changed;
  isEditing = editing;
}
function basicAuth(username, password) {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  return `Basic ${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}`;
}
const DATA_FILE = "GoalHarvest/data/GoalHarvest.json";
const LEGACY_FILE = "GoalHarvest.json";
class LockedFileError extends Error {}
function endpoint(c, path = DATA_FILE) {
  const url = new URL(c.url);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Bitte eine HTTPS-Adresse ohne Zugangsdaten, Parameter oder Fragment angeben.",
    );
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/remote.php/dav/files/${encodeURIComponent(c.username)}/${path.split("/").map(encodeURIComponent).join("/")}`;
  return url.href;
}
async function request(method, headers = {}, body, path = DATA_FILE) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    return await fetch(endpoint(config, path), {
      method,
      headers: {
        Authorization: basicAuth(config.username, config.password),
        ...headers,
      },
      body,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError")
      throw new Error("Nextcloud antwortet nicht. Bitte erneut versuchen.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
async function readRemote(path = DATA_FILE) {
  const response = await request("GET", {}, undefined, path);
  if (response.status === 404) return { exists: false, etag: null };
  if (!response.ok)
    throw new Error(`Nextcloud antwortet mit HTTP ${response.status}.`);
  const etag = response.headers.get("ETag");
  if (!etag || etag.startsWith("W/"))
    throw new Error(
      "Nextcloud liefert keinen lesbaren starken ETag. Bitte CORS und ETag-Freigabe prüfen.",
    );
  const remote = await response.json();
  if (!valid(remote))
    throw new Error(
      "Die Nextcloud-Datei enthält keine gültigen GoalHarvest-Daten.",
    );
  return { exists: true, etag, data: normalizeData(remote) };
}
async function lockDescription(active) {
  try {
    const response = await request(
      "PROPFIND",
      { "Content-Type": "application/xml", Depth: "0" },
      '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:nc="http://nextcloud.org/ns"><d:prop><nc:lock/><nc:lock-owner-type/><nc:lock-owner-editor/></d:prop></d:propfind>',
    );
    if (!response.ok || config !== active || typeof DOMParser === "undefined")
      return "";
    const document = new DOMParser().parseFromString(
      await response.text(),
      "application/xml",
    );
    const property = (name) =>
      document
        .getElementsByTagNameNS("http://nextcloud.org/ns", name)[0]
        ?.textContent?.trim();
    if (property("lock") !== "1") return "";
    if (property("lock-owner-editor") === "text")
      return " Nextcloud meldet eine Sperre durch Text.";
    if (property("lock-owner-type") === "2")
      return " Nextcloud meldet eine WebDAV-Sperre.";
    if (property("lock-owner-type") === "0")
      return " Nextcloud meldet eine Benutzersperre.";
    if (property("lock-owner-type") === "1")
      return " Nextcloud meldet eine Sperre durch einen Online-Editor.";
  } catch {
    // Eine fehlgeschlagene Diagnose darf die vorgemerkte Änderung nicht blockieren.
  }
  return "";
}
async function conditionalRequest(method, headers, body, path = DATA_FILE) {
  const active = config;
  let response = await request(method, headers, body, path);
  const match = headers["If-Match"]?.match(/^"(.+)-(gzip|br)"$/);
  if (response.status !== 412 || !match || config !== active) return response;

  // Manche Webserver hängen bei komprimierten GET-Antworten eine Kodierung
  // an den ETag an, erwarten bei If-Match aber den ursprünglichen ETag.
  const current = await readRemote(path);
  if (config !== active || !current.exists || current.etag !== headers["If-Match"])
    return response;
  response = await request(
    method,
    { ...headers, "If-Match": `"${match[1]}"` },
    body,
    path,
  );
  return response;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
}
function same(a, b) {
  const normalize = (value) => {
    const result = normalizeData(value);
    if (Array.isArray(result.taskOrder) && result.taskOrder.length === 0)
      delete result.taskOrder;
    return canonical(result);
  };
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}
async function ensureFolders(active) {
  for (const folder of ["GoalHarvest", "GoalHarvest/data"]) {
    if (config !== active) throw new Error("Verbindung wurde geändert.");
    const response = await request("MKCOL", {}, undefined, folder);
    if (!response.ok && response.status !== 405)
      throw new Error(
        `Nextcloud-Ordner konnte nicht angelegt werden (HTTP ${response.status}).`,
      );
  }
}
async function verifyCopiedLegacy(active, target) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const source = await readRemote(LEGACY_FILE);
    if (config !== active) throw new Error("Verbindung wurde geändert.");
    if (!source.exists || same(source.data, target.data)) {
      delete config.migrationPending;
      storeConfig();
      return target;
    }
    const sourceTime = Date.parse(source.data.updatedAt);
    const targetTime = Date.parse(target.data.updatedAt);
    if (
      !Number.isFinite(sourceTime) ||
      !Number.isFinite(targetTime) ||
      sourceTime === targetTime
    )
      throw new Error(
        "Die alte und die neue Datei unterscheiden sich ohne vergleichbare Änderungszeit. Beide Dateien bleiben erhalten; bitte die Datenstände prüfen.",
      );
    if (targetTime > sourceTime) {
      delete config.migrationPending;
      storeConfig();
      return target;
    }
    const response = await conditionalRequest(
      "PUT",
      { "Content-Type": "application/json", "If-Match": target.etag },
      JSON.stringify(source.data),
    );
    if (config !== active) throw new Error("Verbindung wurde geändert.");
    if (!response.ok && ![409, 412].includes(response.status))
      throw new Error(
        `Die Übernahme konnte nicht abgeschlossen werden (HTTP ${response.status}).`,
      );
    target = await readRemote();
    if (!target.exists)
      throw new Error(
        "Die neue Datei ist nicht mehr verfügbar. Die alte Datei bleibt erhalten.",
      );
  }
  throw new Error(
    "Die Dateien wurden während der Übernahme mehrfach geändert. Beide Dateien bleiben erhalten; bitte erneut versuchen.",
  );
}
async function prepareRemote(active) {
  const remote = await readRemote();
  if (config !== active) throw new Error("Verbindung wurde geändert.");
  if (remote.exists)
    return config.migrationPending
      ? verifyCopiedLegacy(active, remote)
      : remote;
  // Eine früher synchronisierte Datei darf nicht durch einen alten Bestand
  // stillschweigend ersetzt werden, wenn sie zwischenzeitlich entfernt wurde.
  if (config.etag && !config.migrationPending) return remote;
  const legacy = await readRemote(LEGACY_FILE);
  if (config !== active) throw new Error("Verbindung wurde geändert.");
  await ensureFolders(active);
  if (!legacy.exists) return remote;
  if (config !== active) throw new Error("Verbindung wurde geändert.");
  const moved = await conditionalRequest(
    "MOVE",
    { Destination: endpoint(config), Overwrite: "F", "If-Match": legacy.etag },
    undefined,
    LEGACY_FILE,
  );
  if (!moved.ok && ![403, 404, 405, 409, 412, 501].includes(moved.status))
    throw new Error(
      `Die vorhandene Datei konnte nicht verschoben werden (HTTP ${moved.status}).`,
    );
  let migrated = await readRemote();
  if (config !== active) throw new Error("Verbindung wurde geändert.");
  if (migrated.exists) {
    if (moved.ok && config.migrationPending) {
      delete config.migrationPending;
      storeConfig();
    }
    return config.migrationPending
      ? verifyCopiedLegacy(active, migrated)
      : migrated;
  }
  if (moved.ok)
    throw new Error(
      "Das Verschieben wurde bestätigt, aber die neue Datei ist nicht lesbar.",
    );
  const source = await readRemote(LEGACY_FILE);
  if (config !== active) throw new Error("Verbindung wurde geändert.");
  if (!source.exists)
    throw new Error(
      `Die bisherige Datei ist nicht mehr verfügbar (Verschieben: HTTP ${moved.status}).`,
    );
  config.migrationPending = true;
  storeConfig();
  const copied = await request(
    "PUT",
    { "Content-Type": "application/json", "If-None-Match": "*" },
    JSON.stringify(source.data),
  );
  if (config !== active) throw new Error("Verbindung wurde geändert.");
  if (!copied.ok && ![409, 412].includes(copied.status))
    throw new Error(
      `Verschieben fehlgeschlagen (HTTP ${moved.status}); Kopieren fehlgeschlagen (HTTP ${copied.status}). Die alte Datei bleibt erhalten.`,
    );
  migrated = await readRemote();
  if (!migrated.exists)
    throw new Error(
      `Die neue Datei konnte nicht angelegt werden (HTTP ${copied.status}). Die alte Datei bleibt erhalten.`,
    );
  return verifyCopiedLegacy(active, migrated);
}
function adopt(remote) {
  setData(remote.data);
  persist();
  config.etag = remote.etag;
  config.dirty = false;
  storeConfig();
  onChange(true);
}
async function upload(remote) {
  const active = config;
  // Nach einer entfernten Datei kann auch der übergeordnete Ordner fehlen.
  // Die Datei selbst wird weiterhin nur mit If-None-Match neu angelegt.
  if (!remote.exists) {
    await ensureFolders(active);
    if (config !== active) return { ok: false, reason: "connection" };
  }
  const snapshot = JSON.stringify(data);
  const response = await conditionalRequest(
    "PUT",
    {
      "Content-Type": "application/json",
      ...(remote.exists
        ? { "If-Match": remote.etag }
        : { "If-None-Match": "*" }),
    },
    snapshot,
  );
  if (config !== active) return { ok: false, reason: "connection" };
  if (response.status === 412 || response.status === 409) {
    // Ein HTTP-Konflikt bedeutet nicht zwangsläufig, dass sich die Datei
    // geändert hat (z. B. kann Nextcloud den Schreibvorgang ablehnen).
    const current = await readRemote();
    if (config !== active) return { ok: false, reason: "connection" };
    if (
      current.exists === remote.exists &&
      (!current.exists || current.etag === remote.etag)
    )
      throw new Error(
        `Nextcloud hat das Speichern abgelehnt (HTTP ${response.status}), obwohl sich die Dateiversion nicht geändert hat. Bitte Server und Dateisperren prüfen.`,
      );
    return { ok: false, reason: "precondition", status: response.status };
  }
  if (response.status === 423) {
    const detail = await lockDescription(active);
    if (config !== active) return { ok: false, reason: "connection" };
    throw new LockedFileError(
      `Nextcloud meldet eine Dateisperre (HTTP 423).${detail} Änderungen bleiben auf diesem Gerät gespeichert; GoalHarvest versucht es automatisch erneut.`,
    );
  }
  if (response.status === 404)
    throw new Error(
      "Nextcloud findet den Zielpfad nicht (HTTP 404). Bitte Benutzername sowie Zugriff auf GoalHarvest/data prüfen und erneut versuchen.",
    );
  if (!response.ok)
    throw new Error(
      `Speichern in Nextcloud fehlgeschlagen (HTTP ${response.status}).`,
    );
  let etag = response.headers.get("ETag");
  if (!etag || etag.startsWith("W/")) {
    const saved = await readRemote();
    if (config !== active) return { ok: false, reason: "connection" };
    if (!saved.exists)
      return { ok: false, reason: "missing-after-save", status: response.status };
    if (!same(JSON.parse(snapshot), saved.data))
      return { ok: false, reason: "different-after-save", status: response.status };
    etag = saved.etag;
  }
  config.etag = etag;
  config.dirty = JSON.stringify(data) !== snapshot;
  config.lastSync = new Date().toISOString();
  storeConfig();
  setState(
    "synced",
    config.dirty
      ? "Weitere Änderungen werden synchronisiert …"
      : "Mit Nextcloud synchronisiert",
  );
  if (config.dirty) scheduleSync();
  return { ok: true };
}
function uploadFailureMessage(result) {
  if (result?.reason === "missing-after-save")
    return `Nextcloud meldet einen erfolgreichen Upload (HTTP ${result.status}), aber die Datei ist anschließend nicht auffindbar. Bitte Zielpfad und Nextcloud-Server prüfen.`;
  if (result?.reason === "different-after-save")
    return `Nextcloud meldet einen erfolgreichen Upload (HTTP ${result.status}), liefert beim erneuten Lesen aber andere Daten. Bitte Cache und Nextcloud-Server prüfen.`;
  if (result?.reason === "precondition")
    return `Nextcloud hat den Upload wiederholt abgelehnt (HTTP ${result.status}), während sich die Dateiversion geändert hat. Bitte erneut versuchen und andere aktive Geräte prüfen.`;
  return "Die Synchronisation konnte nicht abgeschlossen werden. Bitte erneut versuchen.";
}
export function markDirty() {
  if (!config) return;
  config.dirty = true;
  storeConfig();
  setState("waiting", "Änderungen warten auf Synchronisation …");
  scheduleSync();
}
export function scheduleSync(delay = 800) {
  clearTimeout(timer);
  timer = setTimeout(() => sync(), delay);
}
export async function connectSync(url, username, password) {
  const candidate = {
    url: url.trim(),
    username: username.trim(),
    password,
    etag: null,
    dirty: data.goals.length > 0,
  };
  if (!candidate.username || !candidate.password)
    throw new Error("Bitte Benutzername und App-Passwort eingeben.");
  endpoint(candidate);
  config = candidate;
  storeConfig();
  setState("waiting", "Verbindung wird geprüft …");
  await sync();
}
export function disconnectSync() {
  clearTimeout(timer);
  config = null;
  localStorage.removeItem(CONFIG_KEY);
  setState("disconnected", "Nicht verbunden");
}
export async function retrySync() {
  if (!config) return;
  if (state.kind === "conflict")
    setState("waiting", "Synchronisation wird geprüft …");
  await sync();
}
export async function sync() {
  if (!config || running || state.kind === "conflict") return;
  if (isEditing()) {
    scheduleSync(5000);
    return;
  }
  running = true;
  const active = config;
  setState("syncing", "Synchronisiere …");
  try {
    let lastFailure;
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await prepareRemote(active);
      if (config !== active) return;
      if (!remote.exists) {
        if (config.etag) {
          setState(
            "conflict",
            "Die Cloud-Datei wurde entfernt. Bitte Konflikt lösen.",
            conflictDetails(remote),
          );
          return;
        }
        lastFailure = await upload(remote);
        if (config !== active || lastFailure.ok) return;
        continue;
      }
      if (same(data, remote.data)) {
        config.etag = remote.etag;
        config.dirty = false;
        config.lastSync = new Date().toISOString();
        storeConfig();
        setState("synced", "Mit Nextcloud synchronisiert");
        return;
      }
      const localTime = Date.parse(data.updatedAt);
      const remoteTime = Date.parse(remote.data.updatedAt);
      let direction;
      const localWithoutTime = { ...data };
      const remoteWithoutTime = { ...remote.data };
      delete localWithoutTime.updatedAt;
      delete remoteWithoutTime.updatedAt;
      const sameContent = same(localWithoutTime, remoteWithoutTime);
      if (
        sameContent &&
        Number.isFinite(localTime) &&
        !Number.isFinite(remoteTime)
      )
        direction = "upload";
      else if (
        sameContent &&
        !Number.isFinite(localTime) &&
        Number.isFinite(remoteTime)
      )
        direction = "download";
      else if (
        Number.isFinite(localTime) &&
        Number.isFinite(remoteTime) &&
        localTime !== remoteTime
      )
        direction = localTime > remoteTime ? "upload" : "download";
      else if (config.etag === remote.etag && config.dirty)
        direction = "upload";
      else if (!config.dirty && (config.etag || data.goals.length === 0))
        direction = "download";
      else {
        setState(
          "conflict",
          "Die Datenstände unterscheiden sich, aber ein eindeutiger Änderungszeitpunkt fehlt. Bitte einmalig auswählen.",
          conflictDetails(remote),
        );
        return;
      }
      if (direction === "upload") {
        lastFailure = await upload(remote);
        if (config !== active || lastFailure.ok) return;
        continue;
      }
      if (isEditing()) {
        setState("waiting", "Synchronisation nach dem Bearbeiten …");
        scheduleSync(5000);
        return;
      }
      adopt(remote);
      config.lastSync = new Date().toISOString();
      storeConfig();
      setState("synced", "Mit Nextcloud synchronisiert");
      return;
    }
    setState(
      "error",
      uploadFailureMessage(lastFailure),
    );
    scheduleSync(3000);
  } catch (error) {
    if (config === active && error instanceof LockedFileError) {
      setState("waiting", error.message);
      scheduleSync(15000);
    } else if (config === active)
      setState(
        "error",
        error instanceof TypeError
          ? `Verbindung fehlgeschlagen. Prüfe Internet und Server sowie die WebDAV-Freigabe für ${globalThis.location?.origin || "diese App-Adresse"} in Nextcloud.`
          : `Synchronisation fehlgeschlagen: ${error.message || "Verbindung prüfen."}`,
      );
  } finally {
    running = false;
    if (config && config !== active) scheduleSync(0);
  }
}
export async function resolveSync(choice) {
  if (
    !config ||
    running ||
    state.kind !== "conflict" ||
    (choice !== "local" && choice !== "cloud")
  )
    return;
  running = true;
  const active = config;
  const previous = state;
  let remote;
  setState(
    "syncing",
    choice === "local"
      ? "Stand wird hochgeladen …"
      : "Cloud-Stand wird übernommen …",
  );
  try {
    remote = await prepareRemote(active);
    if (config !== active) return;
    // Eine Antwort kann verloren gehen, obwohl Nextcloud bereits gespeichert hat.
    if (remote.exists && same(data, remote.data)) {
      config.etag = remote.etag;
      config.dirty = false;
      config.lastSync = new Date().toISOString();
      storeConfig();
      setState("synced", "Mit Nextcloud synchronisiert");
      return;
    }
    if (
      previous.cloudEtag !== (remote.etag ?? null) ||
      previous.localSnapshot !== JSON.stringify(data)
    ) {
      setState(
        "conflict",
        "Ein Datenstand hat sich seit der Anzeige geändert. Bitte nochmals prüfen.",
        conflictDetails(remote),
      );
      return;
    }
    if (choice === "cloud") {
      if (!remote.exists)
        throw new Error("Die Cloud-Datei existiert nicht mehr.");
      setData(remote.data);
    }
    const remoteTime = remote.exists ? Date.parse(remote.data.updatedAt) : NaN;
    touchData(
      Number.isFinite(remoteTime)
        ? Math.max(Date.now(), remoteTime + 1)
        : Date.now(),
    );
    persist();
    config.dirty = true;
    storeConfig();
    onChange(true);
    const result = await upload(remote);
    if (config !== active) return;
    if (!result.ok) {
      const current = await readRemote();
      if (config !== active) return;
      setState(
        "conflict",
        result.reason === "precondition"
          ? "Die Cloud-Datei wurde erneut geändert. Bitte nochmals prüfen."
          : uploadFailureMessage(result),
        conflictDetails(current),
      );
    }
  } catch (error) {
    if (config === active)
      setState(
        "conflict",
        error instanceof TypeError
          ? `Verbindung fehlgeschlagen. Prüfe Internet und die WebDAV-Freigabe für ${globalThis.location?.origin || "diese App-Adresse"} in Nextcloud.`
          : `Konflikt weiterhin offen: ${error.message || "Verbindung prüfen."}`,
        remote
          ? conflictDetails(remote)
          : {
              local: previous.local,
              cloud: previous.cloud,
              cloudEtag: previous.cloudEtag,
              localSnapshot: previous.localSnapshot,
            },
      );
  } finally {
    running = false;
  }
}
export function startSync() {
  if (config) scheduleSync(50);
  setInterval(() => {
    if (state.kind !== "conflict") sync();
  }, 30000);
  window.addEventListener("online", () => {
    if (state.kind !== "conflict") sync();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.kind !== "conflict") sync();
  });
}
