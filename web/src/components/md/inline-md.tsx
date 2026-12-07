/** Renders the tiny markdown subset our summary lines use: **bold** and `code`. Plain text otherwise. */
export function InlineMd({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") ? (
          <strong key={i} className="font-semibold">
            {p.slice(2, -2).split(/(`[^`]+`)/g).map((q, j) =>
              q.startsWith("`") ? <code key={j} className="font-mono text-[12.5px]">{q.slice(1, -1)}</code> : q,
            )}
          </strong>
        ) : p.startsWith("`") ? (
          <code key={i} className="font-mono text-[12.5px]">
            {p.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
