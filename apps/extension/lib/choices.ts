import { type ClientRecord, clientLinks, clientRef, type MirrorDB } from './db.ts';

/** The choice that opens a box for a client Mirror does not have yet. */
export const ADD_CLIENT = 'add';

/** A client to choose, by its number. */
export interface ClientChoice {
  client: number;
  name: string;
}

/**
 * How a client reads in a list to choose from: its name first, so that typing the name finds it,
 * and its number where it has none.
 */
export const choiceName = (c: { name: string; label: string | null }): string => c.label ?? c.name;

/** Named clients first, by name, and then the others by number. */
export function inChoiceOrder<T extends { name: string; label: string | null }>(
  clients: readonly T[],
): T[] {
  return [...clients].sort(
    (a, b) =>
      Number(a.label === null) - Number(b.label === null) ||
      choiceName(a).localeCompare(choiceName(b), 'en-GB', { numeric: true }),
  );
}

/** Every client a person can choose. One linked to another is that other. */
export async function clientChoices(db: MirrorDB): Promise<ClientChoice[]> {
  const links = await clientLinks(db);
  const label = (c: ClientRecord) => c.label ?? c.sharedLabel ?? null;
  return inChoiceOrder(
    (await db.getAll('clients'))
      .filter((c) => !links.has(c.orgKey))
      .map((c) => ({ client: c.ref, name: clientRef(c.ref), label: label(c) })),
  ).map((c) => ({ client: c.client, name: choiceName(c) }));
}
