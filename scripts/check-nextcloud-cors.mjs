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
    const response = await fetch(url, {
      method: "OPTIONS",
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
      headers: {
        Origin: appOrigin,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers":
          "authorization,content-type,if-match,if-none-match",
      },
    });
    const allowedOrigin = response.headers.get("access-control-allow-origin");
    const allowedHeaders = (
      response.headers.get("access-control-allow-headers") || ""
    )
      .toLowerCase()
      .split(",")
      .map((value) => value.trim());
    const allowedMethods = (
      response.headers.get("access-control-allow-methods") || ""
    )
      .toUpperCase()
      .split(",")
      .map((value) => value.trim());
    const headersOk = [
      "authorization",
      "content-type",
      "if-match",
      "if-none-match",
    ].every(
      (header) =>
        allowedHeaders.includes(header) || allowedHeaders.includes("*"),
    );
    const ok =
      response.ok &&
      allowedOrigin === appOrigin &&
      (allowedMethods.includes("PUT") || allowedMethods.includes("*")) &&
      headersOk;
    console.log(
      `HTTP ${response.status} · Origin: ${allowedOrigin || "nicht freigegeben"}`,
    );
    console.log(
      ok
        ? "CORS-Vorabfrage für PUT erfolgreich. Anmeldung und ETag müssen noch geprüft werden."
        : "CORS-Vorabfrage nicht erfolgreich. Nextcloud- und Webserver-Konfiguration prüfen.",
    );
    if (!ok) process.exitCode = 1;
  } catch (error) {
    console.error(`Prüfung fehlgeschlagen: ${error.message}`);
    process.exitCode = 1;
  }
}
