// Logo original OrthoPlan Vet : un goniomètre stylisé (deux segments, un arc d'angle)
// et un repère circulaire évoquant une tête fémorale / un point de mesure.
type Props = { size?: number; withWordmark?: boolean; className?: string };

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="OrthoPlan Vet">
      <rect width="64" height="64" rx="14" fill="var(--op-color-primary)" />
      <g
        fill="none"
        stroke="var(--op-color-primary-fg)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14 48 H50" />
        <path d="M14 48 L40 20" />
        <path d="M29 48 A15 15 0 0 0 24.2 37" />
      </g>
      <circle
        cx="44"
        cy="17"
        r="6"
        fill="var(--op-color-accent)"
        stroke="var(--op-color-primary-fg)"
        strokeWidth="2.5"
      />
    </svg>
  );
}

export function Logo({ size = 32, withWordmark = true, className }: Props) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <LogoMark size={size} />
      {withWordmark && (
        <span className="text-lg font-semibold tracking-tight">
          OrthoPlan<span className="text-primary"> Vet</span>
        </span>
      )}
    </span>
  );
}
