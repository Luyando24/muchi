#!/usr/bin/env bash
# Exports libpq PG* environment variables from a postgres URL stored in an
# environment variable, so the password never appears in process arguments.
# Usage: load_pg_env SOURCE_DB_URL
load_pg_env() {
  local var_name="${1:?usage: load_pg_env VAR_NAME}"
  local exports
  exports="$(
    DB_URL_VAR="$var_name" node -e '
      const raw = process.env[process.env.DB_URL_VAR];
      if (!raw) { console.error("Missing " + process.env.DB_URL_VAR); process.exit(1); }
      let u;
      try { u = new URL(raw); } catch { console.error("Invalid database URL in " + process.env.DB_URL_VAR); process.exit(1); }
      if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
        console.error(process.env.DB_URL_VAR + " must start with postgres:// or postgresql://");
        process.exit(1);
      }
      const q = (v) => "\x27" + String(v).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
      const host = u.hostname.replace(/^\[|\]$/g, "");
      const port = u.port || "5432";
      const user = decodeURIComponent(u.username || "postgres");
      const database = decodeURIComponent((u.pathname || "").replace(/^\//, "")) || "postgres";
      const password = decodeURIComponent(u.password || "");
      const sslmode = u.searchParams.get("sslmode") || "";
      const lines = [
        "export PGHOST=" + q(host),
        "export PGPORT=" + q(port),
        "export PGUSER=" + q(user),
        "export PGDATABASE=" + q(database),
        password ? "export PGPASSWORD=" + q(password) : "unset PGPASSWORD",
        sslmode ? "export PGSSLMODE=" + q(sslmode) : "unset PGSSLMODE",
      ];
      console.log(lines.join("\n"));
    '
  )" || return 1
  eval "$exports"
}
