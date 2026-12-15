import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getDB } from '../../data/db';
import { listSnapshots } from '../../data/snapshots';
import { App } from '../App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: () => {} }),
}));
vi.mock('recharts', async (orig) => {
  const mod = await orig<typeof import('recharts')>();
  // jsdom has no layout; give charts a fixed size.
  return { ...mod, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div style={{ width: 400, height: 240 }}>{children}</div> };
});

describe('App', () => {
  beforeEach(async () => {
    await getDB().delete();
    await getDB().open();
  });

  it('logs a match, shows it on the dashboard, and deletes with undo', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('No matches yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Log match' }));
    const sheet = await screen.findByRole('dialog', { name: 'Log match' });
    expect(within(sheet).getByText('(Win)')).toBeInTheDocument(); // default 2–1
    await user.click(within(sheet).getByRole('button', { name: 'Increase Sets played' }));
    expect(within(sheet).getByText('(Draw)')).toBeInTheDocument(); // 2–2
    await user.click(within(sheet).getByRole('button', { name: 'Save match' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Match history')).toBeInTheDocument();
    const stored = await getDB().matches.toArray();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ setsPlayed: 4, setsWon: 2, opponentRating: null, performanceRating: null });

    await user.click(screen.getByRole('button', { name: /^Delete match/ }));
    await waitFor(async () => expect((await getDB().matches.toArray())[0]!.deletedAt).not.toBeNull());
    expect((await listSnapshots(getDB()))[0]!.reason).toBe('delete');
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect((await getDB().matches.toArray())[0]!.deletedAt).toBeNull());
  });

  it('clear all data requires typing DELETE', async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    await getDB().matches.put({
      id: 'x', date: '2026-01-01', setsPlayed: 2, setsWon: 2, hours: 1, opponentRating: null, performanceRating: null,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null,
    });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Clear all data…' }));
    const button = screen.getByRole('button', { name: /Download backup & clear/ });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('Type DELETE to confirm'), 'delete');
    expect(button).toBeDisabled();
    await user.clear(screen.getByLabelText('Type DELETE to confirm'));
    await user.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await act(async () => user.click(button));
    await waitFor(async () => expect(await getDB().matches.count()).toBe(0));
    expect(URL.createObjectURL).toHaveBeenCalled(); // backup downloaded first
    // The data is still recoverable from a snapshot (the boot-time daily one holds identical data, so
    // the pre-clear snapshot is de-duplicated against it).
    expect((await listSnapshots(getDB()))[0]).toMatchObject({ matchCount: 1 });
  });
});
