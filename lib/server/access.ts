import { timingSafeEqual } from "node:crypto";
const good = (v?: string) => !!v && /^[A-Za-z0-9_-]{32,128}$/.test(v);
function same(input: unknown, key?: string) {
  if (!key || !good(key) || typeof input !== "string" || !good(input))
    return false;
  return (
    input.length === key.length &&
    timingSafeEqual(Buffer.from(input), Buffer.from(key))
  );
}
export const validReader = (value: unknown) =>
  same(value, process.env.AERO_READ_TOKEN) && !isDevice(value);
export const canRead = validReader;
export const isDevice = (value: unknown) =>
  same(value, process.env.TELEMETRY_WS_TOKEN) ||
  same(value, process.env.AERO_DEVICE_TOKEN);
export const bearer = (r: Request) =>
  r.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
export const enabled = () =>
  !!process.env.REDIS_URL &&
  (validDevice(process.env.TELEMETRY_WS_TOKEN, 1) ||
    validDevice(process.env.AERO_DEVICE_TOKEN, 2));
// Never use a legacy or viewer key to authenticate a four-probe device.
export const validDevice = (v: unknown, version: 1 | 2) =>
  same(
    v,
    version === 1
      ? process.env.TELEMETRY_WS_TOKEN
      : process.env.AERO_DEVICE_TOKEN,
  ) &&
  !same(v, process.env.AERO_READ_TOKEN) &&
  !same(
    v,
    version === 1
      ? process.env.AERO_DEVICE_TOKEN
      : process.env.TELEMETRY_WS_TOKEN,
  );
