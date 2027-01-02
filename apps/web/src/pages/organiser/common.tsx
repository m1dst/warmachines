/** Small pieces the organiser pages share (spec 020). */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { gameDisplayName } from '@war-machines/shared';

/** "January 2027", or "January 2027 (game 2)" for a replacement. */
export const monthLabel = (gameId: string) => gameDisplayName(gameId);

/** What was just done, announced and focused, because the button that did it may be gone. */
export function useDone(): { message: string | null; box: RefObject<HTMLParagraphElement | null>; say: (text: string) => void } {
  const [message, setMessage] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (turn > 0) box.current?.focus();
  }, [turn]);
  const say = useCallback((text: string) => {
    setMessage(text);
    setTurn((t) => t + 1);
  }, []);
  return { message, box, say };
}

export function Done({ message, box }: { message: string | null; box: RefObject<HTMLParagraphElement | null> }) {
  return message ? (
    <p ref={box} tabIndex={-1} className="notice notice--ok" role="status">
      {message}
    </p>
  ) : null;
}

/** Shown until the first answer arrives, and when one fails. */
export function LoadState({ data, error }: { data: unknown; error: string | null }) {
  if (error)
    return (
      <p className="notice notice--error" role="alert">
        {error}
      </p>
    );
  return data === null ? (
    <p className="muted" role="status">
      Loading…
    </p>
  ) : null;
}
