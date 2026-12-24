/** Warp threads hanging from a loom bar: they read as a "T" and as a voice waveform. */
const THREADS = [
  { x: 9.2, h: 5 },
  { x: 13, h: 10 },
  { x: 16.8, h: 16 },
  { x: 20.6, h: 16 },
  { x: 24.4, h: 10 },
  { x: 28.2, h: 5 },
];

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label="Tilora AI">
      <rect width="40" height="40" rx="10" fill="#1E32B4" />
      <rect x="8" y="9" width="24" height="3.6" rx="1.8" fill="#FFFFFF" />
      {THREADS.map(({ x, h }, i) => (
        <rect
          key={x}
          x={x}
          y={14.6}
          width="2.6"
          height={h}
          rx="1.3"
          fill={i === 2 || i === 3 ? '#FFB51F' : i === 1 || i === 4 ? '#FF6B8A' : '#FFFFFF'}
        />
      ))}
    </svg>
  );
}
