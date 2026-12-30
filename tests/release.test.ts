import assert from "node:assert/strict";
import { test } from "node:test";
import { deferContextLoss } from "../components/aero/release";

test("a busy GPU cannot hold up the disconnected screen", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const events: string[] = [];
  const fence = {};
  let busy = true;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    TIMEOUT_EXPIRED: 2,
    isContextLost: () => false,
    fenceSync: () => fence,
    flush: () => events.push("flush"),
    clientWaitSync(sync: object, flags: number, timeout: number) {
      assert.equal(sync, fence);
      assert.equal(flags, 0);
      assert.equal(timeout, 0);
      return busy ? this.TIMEOUT_EXPIRED : 3;
    },
    deleteSync: (sync: object) => {
      assert.equal(sync, fence);
      events.push("release");
    },
  };
  const renderer = {
    getContext: () => gl as unknown as WebGL2RenderingContext,
    forceContextLoss: () => events.push("lose"),
  };
  deferContextLoss(renderer);
  renderer.forceContextLoss();
  assert.deepEqual(events, ["flush"]);
  t.mock.timers.tick(100);
  assert.deepEqual(events, ["flush"]);
  busy = false;
  t.mock.timers.tick(100);
  assert.deepEqual(events, ["flush", "release", "lose"]);
  t.mock.timers.runAll();
  assert.deepEqual(events, ["flush", "release", "lose"]);
});
