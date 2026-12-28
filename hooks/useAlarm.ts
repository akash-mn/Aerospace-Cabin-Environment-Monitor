"use client";

import { useEffect, useRef } from "react";

// Beeps at 1 kHz for 300 ms every second (same tone as the firmware buzzer) and vibrates on phones.
export function useAlarm(active: boolean, enabled: boolean) {
  const ctx = useRef<AudioContext | null>(null);

  // Browsers only allow audio after a tap, so unlock it on the first interaction.
  useEffect(() => {
    const unlock = () => {
      if (typeof AudioContext === "undefined") return;
      ctx.current ??= new AudioContext();
      void ctx.current.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      void ctx.current?.close().catch(() => {});
      ctx.current = null;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    navigator.vibrate?.([300, 150, 300]);
    if (!enabled) return;

    const beep = () => {
      try {
        ctx.current ??= new AudioContext();
        const c = ctx.current;
        void c.resume();
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = "square";
        osc.frequency.value = 1000;
        gain.gain.value = 0.05;
        osc.connect(gain);
        gain.connect(c.destination);
        osc.start();
        osc.stop(c.currentTime + 0.3);
      } catch {
        /* audio not available */
      }
    };
    beep();
    const id = setInterval(beep, 1000);
    return () => clearInterval(id);
  }, [active, enabled]);
}
