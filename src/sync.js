import { data, setData, persist, valid, normalizeData } from "./model.js";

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
function setState(kind, message) {
  state = { kind, message };
  onChange(false);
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
function endpoint(c) {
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
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/remote.php/dav/files/${encodeURIComponent(c.username)}/GoalHarvest.json`;
  return url.href;
}
async function request(method, headers = {}, body) {
  return fetch(endpoint(config), {
    method,
    headers: {
      Authorization: basicAuth(config.username, config.password),
      ...headers,
    },
    body,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
}
async function readRemote() {
  const response = await request("GET");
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
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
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
  const snapshot = JSON.stringify(data);
  const response = await request(
    "PUT",
    {
      "Content-Type": "application/json",
      ...(remote.exists
        ? { "If-Match": remote.etag }
        : { "If-None-Match": "*" }),
    },
    snapshot,
  );
  if (config !== active) return;
  if (response.status === 412 || response.status === 409) {
    setState(
      "conflict",
      "Die Cloud-Datei wurde gleichzeitig geändert. Bitte Konflikt lösen.",
    );
    return;
  }
  if (!response.ok)
    throw new Error(
      `Speichern in Nextcloud fehlgeschlagen (HTTP ${response.status}).`,
    );
  const etag = response.headers.get("ETag");
  if (!etag || etag.startsWith("W/"))
    throw new Error(
      "Speichern erfolgreich, aber der neue ETag ist nicht lesbar. Bitte CORS und ETag-Freigabe prüfen.",
    );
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
}
export function markDirty() {
  if (!config) return;
  config.dirty = true;
  storeConfig();
  if (state.kind !== "conflict") {
    setState("waiting", "Änderungen warten auf Synchronisation …");
    scheduleSync();
  }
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
    const remote = await readRemote();
    if (config !== active) return;
    if (!remote.exists) {
      if (config.etag) {
        setState(
          "conflict",
          "Die Cloud-Datei wurde entfernt. Bitte Konflikt lösen.",
        );
        return;
      }
      await upload(remote);
    } else if (config.etag === remote.etag) {
      if (config.dirty) await upload(remote);
      else setState("synced", "Mit Nextcloud synchronisiert");
    } else if (!config.etag && same(data, remote.data)) {
      config.etag = remote.etag;
      config.dirty = false;
      storeConfig();
      setState("synced", "Mit Nextcloud synchronisiert");
    } else if (
      !config.dirty &&
      (!config.etag ? data.goals.length === 0 : true)
    ) {
      if (isEditing()) {
        setState("waiting", "Synchronisation nach dem Bearbeiten …");
        scheduleSync(5000);
        return;
      }
      adopt(remote);
      config.lastSync = new Date().toISOString();
      storeConfig();
      setState("synced", "Mit Nextcloud synchronisiert");
    } else
      setState(
        "conflict",
        "Auf diesem Gerät und in Nextcloud liegen unterschiedliche Änderungen. Bitte Konflikt lösen.",
      );
  } catch (error) {
    if (config === active)
      setState(
        "error",
        error instanceof TypeError
          ? `Verbindung fehlgeschlagen. Prüfe Internet und Server sowie die WebDAV-Freigabe für ${globalThis.location?.origin || "diese App-Adresse"} in Nextcloud.`
          : `Synchronisation fehlgeschlagen: ${error.message || "Verbindung prüfen."}`,
      );
  } finally {
    running = false;
  }
}
export async function resolveSync(choice) {
  if (!config || running) return;
  running = true;
  const active = config;
  try {
    const remote = await readRemote();
    if (config !== active) return;
    if (choice === "cloud") {
      if (!remote.exists)
        throw new Error("Die Cloud-Datei existiert nicht mehr.");
      adopt(remote);
      config.lastSync = new Date().toISOString();
      storeConfig();
      setState("synced", "Cloud-Daten übernommen");
    } else if (choice === "local") await upload(remote);
  } catch (error) {
    if (config === active)
      setState("conflict", `Konflikt weiterhin offen: ${error.message}`);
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
