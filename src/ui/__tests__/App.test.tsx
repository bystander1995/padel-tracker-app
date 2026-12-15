import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppProvider } from '../AppContext';
import { makeStore } from '../../test/helpers';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], offlineReady: [false, () => {}], updateServiceWorker: async () => {} }),
}));

// Recharts needs a size; jsdom has no layout.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function setup() {
  const { store } = makeStore(new Date().toISOString());
  render(<AppProvider store={store}><App /></AppProvider>);
  return { store, user: userEvent.setup() };
}

describe('App', () => {
  it('logs a match in a few taps and shows it in history', async () => {
    const { user, store } = setup();
    await user.click(await screen.findByRole('button', { name: /log match/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('2–1 (Win)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Decrease sets won' }));
    expect(within(dialog).getByText('1–2 (Loss)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save match' }));
    expect(await screen.findByText(/Match logged/)).toBeInTheDocument();
    const [m] = await store.activeMatches();
    expect(m).toMatchObject({ setsPlayed: 3, setsWon: 1, hours: 1.5, opponentRating: null, performanceRating: null });
    expect(screen.getByLabelText('Loss')).toBeInTheDocument();
  });

  it('deletes with undo', async () => {
    const { user, store } = setup();
    await store.addMatch({ date: store.today(), setsPlayed: 2, setsWon: 1, hours: 1, opponentRating: 5, performanceRating: 6 });
    await user.click(await screen.findByRole('tab', { name: /more/i }));
    await user.click(screen.getByRole('tab', { name: /dashboard/i }));
    await user.click(await screen.findByRole('button', { name: /delete match/i }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByRole('button', { name: /delete match/i });
    expect(await store.activeMatches()).toHaveLength(1);
  });

  it('clear all needs the word DELETE', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const btn = screen.getByRole('button', { name: 'Clear all data' });
    expect(btn).toBeDisabled();
    await user.type(screen.getByLabelText(/to confirm/i), 'delete');
    expect(btn).toBeDisabled();
    await user.clear(screen.getByLabelText(/to confirm/i));
    await user.type(screen.getByLabelText(/to confirm/i), 'DELETE');
    expect(btn).toBeEnabled();
    expect(screen.getByText('Storage protected')).toBeInTheDocument();
  });
});
