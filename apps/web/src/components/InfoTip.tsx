import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const GAP = 8;
const MAX_WIDTH = 260;

/** Keyboard focus only (a mouse click or tap opens via `open` instead). */
function focusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/**
 * An explanation for the element it sits in (its host: the stat box, table header, heading or
 * words). There is no visible badge: the button is transparent and stretched over the host by CSS,
 * so the tip shows while the mouse is over the host, on keyboard focus (the host is outlined), or by
 * tapping the host (touch); tapping elsewhere or Escape closes it. The text is the button's
 * accessible description, so screen readers read it without opening anything.
 *
 * `floating` positions the panel against the viewport (kept on screen, below the button or above it
 * when there is no room), for places that clip overflow such as the scrollable leaderboard table.
 */
export function InfoTip({ label, children, floating = false }: { label: string; children: ReactNode; floating?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  const ref = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const shown = open || hover || focus;

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect();
    if (!b) return;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const width = Math.min(MAX_WIDTH, Math.max(vw - 2 * GAP, 160));
    const left = Math.max(Math.min(b.left + b.width / 2 - width / 2, vw - width - GAP), GAP);
    const height = pop.current?.offsetHeight ?? 0;
    const below = b.bottom + GAP;
    const top = below + height > vh - GAP && b.top - GAP - height >= GAP ? b.top - GAP - height : below;
    setStyle({ top, left, width });
  }, []);

  // Floating tips open when the mouse is anywhere over the element they explain: the nearest
  // ancestor marked `data-tip-host` (e.g. a whole stat box), else the parent (e.g. a table header).
  useEffect(() => {
    const el = ref.current;
    const host = floating && el ? (el.closest<HTMLElement>('[data-tip-host]') ?? el.parentElement) : null;
    if (!host) return;
    const enter = () => setHover(true);
    const leave = () => setHover(false);
    host.addEventListener('mouseenter', enter);
    host.addEventListener('mouseleave', leave);
    return () => {
      host.removeEventListener('mouseenter', enter);
      host.removeEventListener('mouseleave', leave);
    };
  }, [floating]);

  useLayoutEffect(() => {
    if (!floating || !shown) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [floating, shown, place]);

  const cls = ['infotip', open ? 'infotip--open' : '', floating ? 'infotip--floating' : '', floating && shown && style ? 'infotip--shown' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <span className={cls} ref={ref}>
      <button
        ref={btn}
        type="button"
        className="infotip__btn"
        aria-label={`About ${label}`}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onFocus={floating ? (e) => setFocus(focusVisible(e.currentTarget)) : undefined}
        onBlur={floating ? () => setFocus(false) : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (e.currentTarget as HTMLButtonElement).blur();
        }}
      />
      <span role="tooltip" id={id} className="infotip__pop" ref={pop} style={floating ? style : undefined}>
        {children}
      </span>
    </span>
  );
}

/** Inline text with an explanation that opens while the mouse is over the text (or on tap/focus). */
export function Explained({ label, info, children }: { label: string; info: ReactNode; children: ReactNode }) {
  return (
    <span className="explained">
      {children}
      <InfoTip label={label} floating>
        {info}
      </InfoTip>
    </span>
  );
}

/** A table column header with an explanation (floating: tables scroll sideways on phones). */
export function ColumnHeader({ label, num, info }: { label: string; num?: boolean; info?: ReactNode }) {
  return (
    <th scope="col" className={num ? 'num' : undefined}>
      {label}
      {info ? (
        <InfoTip label={label} floating>
          {info}
        </InfoTip>
      ) : null}
    </th>
  );
}
