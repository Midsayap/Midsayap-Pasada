interface LogoProps {
  size?: number;
  inverted?: boolean;
  showWordmark?: boolean;
}

export function LogoMark({ size = 32, inverted = false }: { size?: number; inverted?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="40" height="40" rx="10" fill={inverted ? '#FACC15' : '#0A0A0B'} />
      <path
        d="M9 26.5L15.2 12.5H25.2C28.8 12.5 31 14.8 30.2 18.2C29.4 21.5 26.6 23.2 23 23.2H16.6L15.1 26.5H9Z"
        fill={inverted ? '#0A0A0B' : '#FACC15'}
      />
      <path
        d="M17.9 19.6H22.2C23.7 19.6 24.8 18.9 25.1 17.7C25.3 16.6 24.5 16 23.1 16H19.4L17.9 19.6Z"
        fill={inverted ? '#FACC15' : '#0A0A0B'}
      />
      <path d="M18.5 26.5L22 24.5H28.5L26 27.5H18.5V26.5Z" fill={inverted ? '#0A0A0B' : '#FFFFFF'} />
    </svg>
  );
}

export function BrandWordmark({ inverted = false, size = 28 }: LogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <LogoMark size={size} inverted={inverted} />
      <span
        className={`font-display text-lg font-extrabold tracking-tight leading-none ${
          inverted ? 'text-white' : 'text-neutral-950'
        }`}
      >
        Midsayap Pasada
      </span>
    </span>
  );
}
