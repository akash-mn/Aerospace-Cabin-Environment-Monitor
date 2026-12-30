import { Pool, type PoolConfig } from "pg";
import Redis from "ioredis";
import { bundledCA } from "./aiven";
const globalStore = globalThis as typeof globalThis & {
  aeroPool?: Pool;
  aeroCache?: Redis;
};
export function pgConfig(
  value: string,
  ca = process.env.AIVEN_CA_CERT,
): PoolConfig {
  const u = new URL(value.trim());
  ca = ca
    ?.trim()
    .replace(/^"|"$/g, "")
    .replace(/\\r\\n|\\n|\r\n/g, "\n")
    .trim();
  if (!["postgresql:", "postgres:"].includes(u.protocol))
    throw new Error("PostgreSQL URL required");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  // An explicit operator CA wins, including during certificate rotation.
  // Never let the service URI override verification or choose a CA file.
  ca ||= bundledCA(u.hostname);
  const options: PoolConfig = {
    host: u.hostname.replace(/[\[\]]/g, ""),
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
    max: 3,
    connectionTimeoutMillis: 8000,
    statement_timeout: 7000,
    idleTimeoutMillis: 12000,
    allowExitOnIdle: true,
    application_name: "aerosense",
    ssl:
      local && !ca
        ? false
        : {
            rejectUnauthorized: true,
            ...(ca ? { ca } : {}),
          },
  };
  if (!local && u.hostname.toLowerCase().endsWith(".aivencloud.com") && !ca)
    throw new Error("Missing AIVEN_CA_CERT");
  return options;
}
export function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing");
  if (!globalStore.aeroPool) {
    const pool = new Pool(pgConfig(process.env.DATABASE_URL));
    pool.on("error", () =>
      console.error("[AeroSense] PostgreSQL pool disconnected"),
    );
    globalStore.aeroPool = pool;
  }
  return globalStore.aeroPool;
}
export function cache() {
  if (!process.env.REDIS_URL) throw new Error("REDIS_URL missing");
  if (!globalStore.aeroCache) {
    const url = new URL(process.env.REDIS_URL);
    if (
      url.protocol !== "rediss:" &&
      !(
        url.protocol === "redis:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )
    )
      throw new Error("Use TLS for remote Redis");
    const r = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 4000,
      commandTimeout: 6000,
      retryStrategy: (k) => (k > 5 ? null : Math.min(k * 200, 1500)),
    });
    r.on("error", () => console.error("[AeroSense] Redis unavailable"));
    r.on("end", () => {
      if (globalStore.aeroCache === r) delete globalStore.aeroCache;
    });
    globalStore.aeroCache = r;
  }
  return globalStore.aeroCache;
}
