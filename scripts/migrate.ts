import { readFileSync, existsSync } from "node:fs";
import { db } from "../lib/server/db";
async function migrate() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const pool = db();
  try {
    await pool.query(readFileSync("db/001_telemetry.sql", "utf8"));
    console.log("AeroSense schema ready");
  } finally {
    await pool.end();
  }
}
migrate().catch((e) => {
  console.error(
    "Migration failed",
    e.code ?? "Check PostgreSQL settings and certificate",
  );
  process.exitCode = 1;
});
