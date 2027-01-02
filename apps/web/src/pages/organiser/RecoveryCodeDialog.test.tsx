/** The recovery code is shown once and kept nowhere (spec 020, US3, FR-2018). */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RecoveryCodeDialog } from './RecoveryCodeDialog.js';
import { useStorage } from './test-server.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the code, when it ends and how to pass it on, and closes only once that is done', () => {
  const stored = useStorage();
  const session = vi.fn();
  vi.stubGlobal('sessionStorage', { setItem: session, getItem: () => null });
  const onClose = vi.fn();
  const { container } = render(<RecoveryCodeDialog callsign="M0MEM" code="WM-SECRET" expiresAt="2027-01-04T10:00:00Z" onClose={onClose} />);
  const dialog = screen.getByRole('dialog', { name: 'Recovery code for M0MEM' });
  expect(dialog.textContent).toContain('WM-SECRET');
  expect(dialog.textContent).toMatch(/until .*2027.*10:00/);
  expect(dialog.textContent).toContain('not a group chat');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copy code' }));
  const close = screen.getByRole<HTMLButtonElement>('button', { name: 'Close' });
  expect(close.disabled).toBe(true);
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false); // Escape
  fireEvent.click(screen.getByLabelText('I have passed it on or saved it'));
  expect(close.disabled).toBe(false);
  fireEvent.click(close);
  expect(onClose).toHaveBeenCalledOnce();
  expect([...stored.values()].join()).not.toContain('SECRET');
  expect(session).not.toHaveBeenCalled();
  expect(container.innerHTML).not.toContain('localStorage');
});
