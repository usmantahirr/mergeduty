export { cn } from "cn"


/** "1 d 7 h" -> "1d 7h" for dense tables and tiles (text audit); messages keep the spaced form. */
export function compactDuration(s: string): string {
  return s.replace(/(\d+) ([dhm])\b/g, "$1$2");
}

/** Text audit rule 7: the "why" of a risky change as a short tag; the full sentence goes in the tooltip. */
export function whyTag(why: string): string {
  const w = why.toLowerCase();
  if (w.includes("protected")) return "Protected";
  if (w.includes("stateful")) return "Stateful";
  if (w.includes("replace")) return "Replaced";
  return "Removed";
}

/** Text audit (Team overview): "Information requested by Fay; approved after the update" → "Info requested → approved". */
export function shortOutcome(o: string): string {
  if (o.startsWith("Information requested")) return /approved/i.test(o) ? "Info requested → approved" : "Info requested";
  if (o.startsWith("Approved")) return "Approved";
  const open = o.match(/^Open, with (.+)$/);
  return open ? `Open · ${open[1]}` : o;
}
