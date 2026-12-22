import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode, RefObject } from 'react';

/** Keep contextual controls beside their anchor and inside the viewport. */
export function AnchoredPopover({ anchor, label, children, className }: { anchor: RefObject<HTMLElement | null>; label: string; children: ReactNode; className: string }) {
  const popup = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      if (!anchor.current || !popup.current) return;
      const target = anchor.current.getBoundingClientRect();
      const box = popup.current.getBoundingClientRect();
      const gap = 8, margin = 8;
      const preferredLeft = target.left - box.width - gap;
      const right = target.right + gap;
      const left = preferredLeft >= margin ? preferredLeft : right + box.width <= window.innerWidth - margin ? right : Math.max(margin, Math.min(target.left, window.innerWidth - box.width - margin));
      // Leave room for a couple of status or blocker lines without moving the controls later.
      const reserve = 3 * (parseFloat(window.getComputedStyle(popup.current).fontSize) || 12);
      const top = Math.max(margin, Math.min(target.top, window.innerHeight - box.height - reserve - margin));
      setPosition({ left, top, maxHeight: Math.max(0, window.innerHeight - top - margin) });
    };
    place();
    const onScroll = (event: Event) => { if (event.target instanceof Node && popup.current?.contains(event.target)) return; place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', onScroll, true); };
  }, [anchor]);
  return createPortal(<div ref={popup} className={className} role="group" aria-label={label} style={{ left: position?.left ?? 0, top: position?.top ?? 0, maxHeight: position?.maxHeight, visibility: position ? 'visible' : 'hidden' }}>{children}</div>, document.body);
}
