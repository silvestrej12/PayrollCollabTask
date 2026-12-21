interface PayloLogoProps {
  size?: number;
  variant?: 'violet' | 'navy';
  className?: string;
}

export function PayloLogo({
  size = 40,
  variant = 'violet',
  className,
}: PayloLogoProps) {
  const bgFill = variant === 'navy' ? 'var(--navy)' : 'var(--violet)';
  const textFill = variant === 'navy' ? 'var(--violet)' : 'var(--violet-ink)';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="40" height="40" rx="10" fill={bgFill} />
      <text
        x="20"
        y="27"
        textAnchor="middle"
        fontFamily="'Plus Jakarta Sans', Inter, system-ui, sans-serif"
        fontSize="21"
        fontWeight="800"
        fill={textFill}
      >
        P
      </text>
    </svg>
  );
}
