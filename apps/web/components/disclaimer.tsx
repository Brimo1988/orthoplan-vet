import { ShieldAlert } from "lucide-react";

export function Disclaimer({ text }: { text: string }) {
  return (
    <p
      role="note"
      className="flex items-start gap-2 rounded-md border border-border bg-surface-2 p-3 text-sm text-muted"
    >
      <ShieldAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-warning" />
      <span>{text}</span>
    </p>
  );
}
