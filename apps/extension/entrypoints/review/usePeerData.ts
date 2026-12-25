import type { Release } from '@mirror/core';
import { useCallback, useEffect, useState } from 'react';
import { keptReleases, readReleases } from '../../lib/bench.ts';
import { openMirrorDB } from '../../lib/db.ts';
import { benchServer } from '../../lib/net/benchmarks.ts';
import { comparisons } from '../../lib/take-part.ts';

/** Published summaries of other practices, as last read by this Mirror. */
export interface PeerData {
  /** This build can read them. No released build can. */
  on: boolean;
  releases: Release[];
  /** Null until somebody has asked for them. */
  fetchedAt: number | null;
  /** Asks for the newest. False when they could not be read. */
  read?: () => Promise<boolean>;
}

const NONE: PeerData = { on: false, releases: [], fetchedAt: null };

/** Those kept from last time. Reading newer ones takes a press, so opening a page sends nothing. */
export function usePeerData(): PeerData {
  const [kept, setKept] = useState<Omit<PeerData, 'on' | 'read'>>(NONE);
  useEffect(() => {
    if (!benchServer) return;
    openMirrorDB().then(async (d) => {
      const last = await keptReleases(d);
      d.close();
      if (last) setKept(last);
    });
  }, []);
  const read = useCallback(async () => {
    const d = await openMirrorDB();
    try {
      const server = comparisons(d);
      if (!server) return false;
      setKept(await readReleases(d, server, Date.now()));
      return true;
    } catch {
      return false;
    } finally {
      d.close();
    }
  }, []);
  return benchServer ? { ...kept, on: true, read } : NONE;
}
