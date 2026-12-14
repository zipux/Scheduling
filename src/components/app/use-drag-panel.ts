"use client";

import { useEffect, useRef, useState } from "react";

/** The panel's top-left corner in the viewport. */
export interface PanelPosition {
  x: number;
  y: number;
}

/** Below this width panels fill the screen, so there is nowhere to move them. */
const MIN_VIEWPORT = 640;
/** Pixels the pointer must travel before a press on the header counts as a drag. */
const THRESHOLD = 4;
const EDGE = 8;
/** How much of the header always stays on screen, so the panel can be dragged back. */
const REACH = 120;

function keepReachable(pos: PanelPosition, panel: HTMLElement, headerHeight: number): PanelPosition {
  return {
    x: Math.round(Math.min(Math.max(pos.x, REACH - panel.offsetWidth), window.innerWidth - REACH)),
    y: Math.round(Math.min(Math.max(pos.y, EDGE), Math.max(EDGE, window.innerHeight - headerHeight - EDGE))),
  };
}

/** Styling for the header that moves the panel. */
export const dragHandleClass = "select-none sm:cursor-grab sm:touch-none sm:active:cursor-grabbing";

/**
 * Lets a floating panel be moved by dragging its header. `position` is null until
 * the first drag, while the panel sits at its default place. `onDropped` reports
 * where it was left, for a caller that reopens it there (`initial`); it isn't
 * called during the drag, so only the panel re-renders while it moves.
 */
export function useDragPanel(initial: PanelPosition | null = null, onDropped?: (pos: PanelPosition) => void) {
  const [position, setPosition] = useState(initial);
  const panelRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startY: number; left: number; top: number; last: PanelPosition | null } | null>(null);

  // A smaller window must not leave the panel out of reach.
  useEffect(() => {
    if (!position) return;
    const onResize = () => {
      if (panelRef.current && handleRef.current) setPosition(keepReachable(position, panelRef.current, handleRef.current.offsetHeight));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [position]);

  const onButton = (e: React.SyntheticEvent) => !!(e.target as Element).closest("button, a, input, select");
  const stop = () => {
    const last = drag.current?.last;
    drag.current = null;
    if (last) onDropped?.(last);
  };

  const handleProps = {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      if (e.button !== 0 || !panelRef.current || window.innerWidth < MIN_VIEWPORT || onButton(e)) return;
      const rect = panelRef.current.getBoundingClientRect();
      drag.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, left: rect.left, top: rect.top, last: null };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId || !panelRef.current) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.last && Math.hypot(dx, dy) < THRESHOLD) return;
      d.last = keepReachable({ x: d.left + dx, y: d.top + dy }, panelRef.current, e.currentTarget.offsetHeight);
      setPosition(d.last);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    // Keeps the cursor in the field being typed in.
    onMouseDown(e: React.MouseEvent<HTMLDivElement>) {
      if (!onButton(e)) e.preventDefault();
    },
  };

  return { position, panelRef, handleRef, handleProps };
}
