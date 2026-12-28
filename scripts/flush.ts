import { existsSync } from "node:fs";
import { cache, db } from "../lib/server/db";
import { flush, pending } from "../lib/server/storage";
async function drain() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const pool = db();
  try {
    const initial = await pending();
    for (let i = 0; i < initial; i += 100) await flush();
    console.log("Pending samples remaining", await pending());
  } finally {
    cache().disconnect();
    await pool.end();
  }
}
drain().catch(() => {
  console.error(
    "Could not drain Redis. Check the database, migration and Redis configuration.",
  );
  process.exitCode = 1;
});
