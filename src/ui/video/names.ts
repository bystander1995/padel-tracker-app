import type { VideoAnalysis } from '../../video/db';

/** Display names for players 1-4: You, Partner, Opponent A/B (or P1..P4 until you pick). */
export function playerNames(a: VideoAnalysis): string[] {
  let opp = 0;
  return a.data.players.map((p) => {
    if (p.id === a.meId) return 'You';
    if (p.id === a.partnerId) return 'Partner';
    if (a.meId && a.partnerId) return `Opponent ${'AB'[opp++] ?? ''}`.trim();
    return `P${p.id}`;
  });
}

export const SHOT_LABEL: Record<string, string> = {
  serve: 'Serve', forehand: 'Forehand', backhand: 'Backhand', volley: 'Volley',
  'bandeja/vibora': 'Bandeja / víbora', smash: 'Smash', lob: 'Lob', unknown: 'Unclear',
};

export const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
