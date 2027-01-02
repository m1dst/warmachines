/** The form behind every organiser action (spec 020, contracts/ui.md; FR-2007, FR-2017, FR-2028). */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rememberKey } from '../../lib/remembered-key.js';
import { Action } from './ActionForm.js';
import { useStorage } from './test-server.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const go = () => fireEvent.click(screen.getByRole('button', { name: 'Do it' }));

function setup(extra: Partial<Parameters<typeof Action>[0]> = {}) {
  const onSubmit = vi.fn(async () => undefined);
  render(
    <Action label="Delete account" title="Delete M0ABC" submitLabel="Do it" onSubmit={onSubmit} {...extra}>
      <p>It cannot be undone.</p>
    </Action>,
  );
  const button = screen.getByRole('button', { name: 'Delete account' });
  fireEvent.click(button);
  return { onSubmit, button };
}

describe('action form', () => {
  it('opens under its button with the focus inside, and Cancel gives the focus back', () => {
    const { button } = setup();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('form', { name: 'Delete M0ABC' }).textContent).toContain('It cannot be undone.');
    expect(document.activeElement).toBe(screen.getByLabelText('Reason'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('needs a reason, and the callsign typed in', async () => {
    const { onSubmit } = setup({ typeCallsign: 'M0ABC' });
    type('Type M0ABC to confirm', 'm0abd');
    type('Reason', '   ');
    go();
    expect(screen.getByRole('alert').textContent).toBe('Give a reason.');
    type('Reason', ' asked to ');
    go();
    expect(screen.getByRole('alert').textContent).toBe('Type M0ABC to confirm.');
    expect(onSubmit).not.toHaveBeenCalled();
    type('Type M0ABC to confirm', 'm0abc');
    go();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ reason: 'asked to', confirm: 'm0abc' }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });

  it('never fills in the remembered key, and clears only the key after an error', async () => {
    const stored = useStorage();
    rememberKey('M0ORG', 'WM-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA');
    expect(stored.size).toBe(1);
    setup({
      ownKey: true,
      onSubmit: async () => {
        throw new Error('That is not your current access key.');
      },
    });
    const key = screen.getByLabelText('Your own access key') as HTMLInputElement;
    expect([key.value, key.type, key.autocomplete]).toEqual(['', 'password', 'off']);
    type('Reason', 'lost key');
    type('Your own access key', 'WM-WRONG');
    go();
    expect((await screen.findByRole('alert')).textContent).toBe('That is not your current access key.');
    expect(key.value).toBe('');
    expect((screen.getByLabelText('Reason') as HTMLInputElement).value).toBe('lost key');
  });

  it('marks a dangerous action in its look as well as its words', () => {
    const { button } = setup({ danger: true });
    expect(button.className).toContain('btn--danger');
    expect(screen.getByRole('button', { name: 'Do it' }).className).toContain('btn--danger');
  });
});
