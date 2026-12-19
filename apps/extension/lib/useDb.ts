import { useCallback, useRef } from 'react';
import { type MirrorDB, openMirrorDB } from './db.ts';

/** Opens the local database once per page and hands it to whoever asks. */
export function useDb(): () => Promise<MirrorDB> {
  const ref = useRef<MirrorDB | null>(null);
  return useCallback(async () => {
    ref.current ??= await openMirrorDB();
    return ref.current;
  }, []);
}
