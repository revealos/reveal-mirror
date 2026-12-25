/**
 * A maker's own mark, unchanged, beside its name. It only says where a list comes from.
 * A spreadsheet of the person's own has a plain drawing of one.
 */
export function Logos({ files, name }: { files: readonly string[]; name?: string }) {
  return (
    <span className="logos" aria-hidden="true">
      {files.length === 0 && name && <span className="logo letter">{name[0]}</span>}
      {files.length === 0 && !name && (
        <span className="logo sheet-icon">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M3 3h14v14H3zM3 8h14M3 12.5h14M8.5 8v9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
        </span>
      )}
      {files.map((f) => (
        <span key={f} className="logo">
          <img src={`/providers/${f}`} alt="" />
        </span>
      ))}
    </span>
  );
}

/** What stands for one piece of software. A plain spreadsheet has no maker, so no letter. */
export const markOf = (from: { id: string; name: string; logos: readonly string[] }) =>
  from.id === 'file' ? { files: [] } : { files: from.logos, name: from.name };
