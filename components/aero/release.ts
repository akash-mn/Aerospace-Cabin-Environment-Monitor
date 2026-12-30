import type { WebGLRenderer } from "three";

// R3F disposes its resources and then forces context loss during unmount.
// With software WebGL, loss can block the UI until queued draws finish.
// Delay only that last step on this renderer. A zero timeout polls the GPU.
export function deferContextLoss(
  renderer: Pick<WebGLRenderer, "getContext" | "forceContextLoss">,
) {
  const gl = renderer.getContext();
  if (!("fenceSync" in gl)) return;
  const lose = renderer.forceContextLoss.bind(renderer);
  renderer.forceContextLoss = () => {
    if (gl.isContextLost()) return;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) return lose();
    gl.flush();
    const deadline = performance.now() + 30000;
    const release = () => {
      if (gl.isContextLost()) return;
      const status = gl.clientWaitSync(fence, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED && performance.now() < deadline) {
        setTimeout(release, 100);
        return;
      }
      gl.deleteSync(fence);
      lose();
    };
    setTimeout(release, 100);
  };
}
