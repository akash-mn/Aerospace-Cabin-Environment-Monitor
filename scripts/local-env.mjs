import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const key = () => randomBytes(32).toString("hex");
const pwd = key();
const lines = [
  "# Loopback development only. Use different secrets in production.",
  "AERO_LOCAL_PASSWORD=" + pwd,
  "DATABASE_URL=postgresql://aero:" + pwd + "@127.0.0.1:15432/aerosense",
  "REDIS_URL=redis://:" + pwd + "@127.0.0.1:16379",
  "TELEMETRY_WS_TOKEN=" + key(),
  "AERO_DEVICE_TOKEN=" + key(),
  "AERO_READ_TOKEN=" + key(),
  "AERO_PUBLIC_READ=false",
  "ALERT_SIMULATIONS=false",
  "",
];
try {
  writeFileSync(".env.local", lines.join("\n"), { flag: "wx", mode: 0o600 });
  console.log("Created .env.local. All credentials stay in this file.");
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  console.error(
    "Existing .env.local was left untouched. Use .env.example to configure it manually.",
  );
  process.exitCode = 1;
}
