import type { MirrorDB } from '../../lib/db.ts';

/** A change to the stored records. */
export type Work = (db: MirrorDB) => Promise<void>;
export type Save = (work: Work) => Promise<void>;
/** Opens the stored records to read them. */
export type Open = () => Promise<MirrorDB>;
