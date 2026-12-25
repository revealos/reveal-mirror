/** Lower case, "&" as "and", no punctuation and no trailing company suffix. */
export function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ltd|limited|llp|plc|co uk)\s*$/, '')
    .trim()
    .replace(/\s+/g, ' ');
}
