"use client";

import { ArrowRight, ChevronRight } from "lucide-react";
import { useRef, useState, type PointerEvent } from "react";

const THUMB = 44;
const PAD = 6;

export function SlideToConfirm({
  label,
  onConfirm,
}: {
  label: string;
  onConfirm: () => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const startX = useRef(0);
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const maxX = () =>
    Math.max(0, (track.current?.clientWidth ?? 0) - THUMB - PAD * 2);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    startX.current = e.clientX - x;
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setX(Math.min(maxX(), Math.max(0, e.clientX - startX.current)));
  };
  const up = () => {
    if (!dragging) return;
    setDragging(false);
    if (x >= maxX() * 0.85) {
      setX(maxX());
      onConfirm();
    } else {
      setX(0);
    }
  };

  return (
    <div
      ref={track}
      className="liquid-glass relative h-14 w-full select-none overflow-hidden rounded-full"
      role="group"
      aria-label={label}
    >
      <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm font-medium text-white/60">
        {label}
      </span>
      <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center">
        <ChevronRight size={14} className="text-white/40" />
        <ChevronRight size={14} className="-ml-1.5 text-white/50" />
        <ChevronRight size={14} className="-ml-1.5 text-white/60" />
      </div>
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          setDragging(false);
          setX(0);
        }}
        className="absolute top-1.5 left-1.5 grid size-11 cursor-grab touch-none place-items-center rounded-full bg-white shadow-lg active:cursor-grabbing"
        style={{
          transform: `translateX(${x}px)`,
          transition: dragging
            ? "none"
            : "transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <ArrowRight size={18} className="text-gray-800" />
      </div>
    </div>
  );
}
