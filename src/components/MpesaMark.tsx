interface MpesaMarkProps {
  tone?: 'light' | 'dark';
  size?: 'compact' | 'standard';
  showDemoTag?: boolean;
  tagLabel?: string;
}

export function MpesaMark({
  tone = 'light',
  size = 'standard',
  showDemoTag = false,
  tagLabel,
}: MpesaMarkProps) {
  const isDark = tone === 'dark';
  const isCompact = size === 'compact';
  const resolvedTag = tagLabel ?? (showDemoTag ? 'SIMULATED' : undefined);

  return (
    <span className="inline-flex items-center gap-2 shrink-0 select-none">
      <svg
        viewBox="0 0 118 28"
        className={isCompact ? 'h-5 w-auto' : 'h-6 w-auto'}
        role="img"
        aria-label="M-PESA mobile money mark"
      >
        {/* Subtle Safaricom-style mobile handset & signal wave emblem */}
        <rect
          x="1"
          y="3"
          width="14"
          height="22"
          rx="2.5"
          fill="none"
          stroke={isDark ? '#4ADE80' : '#159E0D'}
          strokeWidth="1.8"
        />
        <line
          x1="5.5"
          y1="21.5"
          x2="10.5"
          y2="21.5"
          stroke={isDark ? '#4ADE80' : '#159E0D'}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {/* Dynamic mobile-money arrow / Kenyan red slash */}
        <path
          d="M5 12.5 L12.5 8.5 L10 15.5 L17.5 11.5"
          fill="none"
          stroke="#DC2626"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17.5" cy="11.5" r="1.6" fill="#DC2626" />

        {/* M-PESA wordmark */}
        <text
          x="24"
          y="20"
          fontFamily="'Outfit', 'Segoe UI', system-ui, sans-serif"
          fontWeight="800"
          fontSize="16.5"
          letterSpacing="0.5"
        >
          <tspan fill={isDark ? '#4ADE80' : '#159E0D'}>M</tspan>
          <tspan fill="#DC2626">-</tspan>
          <tspan fill={isDark ? '#F8FAFC' : '#0F172A'}>PESA</tspan>
        </text>
      </svg>

      {resolvedTag && (
        <span
          className={`font-mono-tabular text-[10px] font-bold tracking-[0.06em] uppercase ${
            isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
          }`}
        >
          {resolvedTag}
        </span>
      )}
    </span>
  );
}
