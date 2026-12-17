import { useCallback, useEffect, useState } from 'react';
import { DB_NAME } from '../../flavour';
import { VideoDB, videoDbName, type PointTag, type VideoAnalysis } from '../../video/db';
import { VideoStore } from '../../video/videoStore';

let shared: VideoStore | null = null;
export function videoStore(): VideoStore {
  shared ??= new VideoStore(new VideoDB(videoDbName(DB_NAME)));
  return shared;
}

export function useAnalyses() {
  const [list, setList] = useState<VideoAnalysis[]>([]);
  const reload = useCallback(async () => setList(await videoStore().list()), []);
  useEffect(() => { void reload(); }, [reload]);
  return { list, reload };
}

export function useAnalysis(id: string) {
  const [a, setA] = useState<VideoAnalysis | null>(null);
  const [tags, setTags] = useState<PointTag[]>([]);
  const reload = useCallback(async () => {
    const vs = videoStore();
    setA((await vs.get(id)) ?? null);
    setTags(await vs.tags(id));
  }, [id]);
  useEffect(() => { void reload(); }, [reload]);
  return { a, tags, reload };
}
