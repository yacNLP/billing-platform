# Sourced by the scripts next to it. Turns a connection string into the
# variables of the PostgreSQL tools, so that the password does not appear in the
# list of processes. The parameters that only Prisma knows are left out.
pg_env() {
  local variables
  variables=$(CONNECTION_STRING="$1" node -e '
    const url = new URL(process.env.CONNECTION_STRING);
    const values = {
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGSSLMODE: url.searchParams.get("sslmode"),
      PGCHANNELBINDING: url.searchParams.get("channel_binding"),
    };
    const quote = (value) => "\x27" + value.replaceAll("\x27", "\x27\\\x27\x27") + "\x27";
    for (const [name, value] of Object.entries(values)) {
      if (value) console.log(`export ${name}=${quote(value)}`);
    }
  ')
  eval "$variables"
}
