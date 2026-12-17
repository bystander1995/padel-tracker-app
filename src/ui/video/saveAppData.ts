import type { Match } from '../../domain/types';
import { appDataFileName, buildAppData } from '../../video/appData';
import type { PointTag, VideoAnalysis } from '../../video/db';
import { downloadText } from '../download';

/** Share (phone → Drive) or download the '<video>.courtlog-app.json' file. Returns a message to show. */
export async function saveAppData(a: VideoAnalysis, tags: PointTag[], match: Match | undefined): Promise<string | null> {
  const name = appDataFileName(a.data.video.fileName);
  const text = JSON.stringify(buildAppData(a, tags, match), null, 2);
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return `Shared ${name}. Choose Drive → CourtLog, then run the Colab notebook again for the report and highlights.`;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return null;
    }
  }
  downloadText(name, text, 'application/json');
  return `Downloaded ${name}. Put it in Google Drive → CourtLog, then run the Colab notebook again for the report and highlights.`;
}
