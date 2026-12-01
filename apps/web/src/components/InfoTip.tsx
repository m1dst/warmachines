import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * A small "?" button with an explanation. Shows on hover (mouse), on keyboard focus, or by tapping
 * (touch); tapping elsewhere or Escape closes it. The text is the button's accessible description,
 * so screen readers read it without opening anything.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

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

  return (
    <span className={`infotip${open ? ' infotip--open' : ''}`} ref={ref}>
      <button
        type="button"
        className="infotip__btn"
        aria-label={`About ${label}`}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (e.currentTarget as HTMLButtonElement).blur();
        }}
      >
        ?
      </button>
      <span role="tooltip" id={id} className="infotip__pop">
        {children}
      </span>
    </span>
  );
}
