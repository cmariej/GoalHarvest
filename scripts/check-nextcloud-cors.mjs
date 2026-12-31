const [server, origin] = process.argv.slice(2);
if (!server || !origin) {
  console.error(
    "Aufruf: node scripts/check-nextcloud-cors.mjs <Nextcloud-URL> <App-Origin>",
  );
  process.exitCode = 1;
} else {
  try {
    const url = new URL(`${server.replace(/\/+$/, "")}/remote.php/dav/files/`);
    const appOrigin = new URL(origin).origin;
    const checks = [
      ["GET", ["authorization"]],
      ["PUT", ["authorization", "content-type", "if-match", "if-none-match"]],
      ["MKCOL", ["authorization"]],
      ["MOVE", ["authorization", "destination", "overwrite", "if-match"]],
    ];
    for (const [method, headers] of checks) {
      const response = await fetch(url, {
        method: "OPTIONS",
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
        headers: {
          Origin: appOrigin,
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": headers.join(","),
        },
      });
      const values = (name) =>
        (response.headers.get(name) || "")
          .toLowerCase()
          .split(",")
          .map((value) => value.trim());
      const allowedOrigin = response.headers.get("access-control-allow-origin");
      const allowedHeaders = values("access-control-allow-headers");
      const allowedMethods = values("access-control-allow-methods");
      const exposed = values("access-control-expose-headers");
      const ok =
        response.ok &&
        allowedOrigin === appOrigin &&
        (allowedMethods.includes(method.toLowerCase()) ||
          allowedMethods.includes("*")) &&
        headers.every(
          (header) =>
            allowedHeaders.includes(header) || allowedHeaders.includes("*"),
        ) &&
        (exposed.includes("etag") || exposed.includes("*"));
      console.log(
        `${method}: HTTP ${response.status} - ${ok ? "OK" : "nicht freigegeben"}`,
      );
      if (!ok) process.exitCode = 1;
    }
    console.log(
      "Anmeldung und Datei-Zugriff muessen separat in GoalHarvest geprueft werden.",
    );
  } catch (error) {
    console.error(`Pruefung fehlgeschlagen: ${error.message}`);
    process.exitCode = 1;
  }
}
