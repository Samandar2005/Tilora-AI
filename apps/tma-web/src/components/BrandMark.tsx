export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Tilora AI logo"
    >
      <rect width="40" height="40" rx="11" fill="#1B365D" />
      {/* 3 ta ovoz to'lqinidan hosil bo'lgan «T» */}
      <rect x="8" y="10" width="24" height="5" rx="2.5" fill="#FFFFFF" />
      <rect x="17.5" y="17" width="5" height="14" rx="2.5" fill="#2AD1C9" />
      <rect x="10" y="17" width="4.5" height="7" rx="2.25" fill="#0D7377" />
      <rect x="25.5" y="17" width="4.5" height="7" rx="2.25" fill="#0D7377" />
    </svg>
  );
}
