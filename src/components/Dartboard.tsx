const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

function arc(r1: number, r2: number, a1: number, a2: number) {
  const p = (r: number, a: number) => [Math.sin(a) * r, -Math.cos(a) * r].map((n) => n.toFixed(2)).join(" ");
  return `M ${p(r1, a1)} L ${p(r2, a1)} A ${r2} ${r2} 0 0 1 ${p(r2, a2)} L ${p(r1, a2)} A ${r1} ${r1} 0 0 0 ${p(r1, a1)} Z`;
}

/** Decorative dartboard drawn in SVG. */
export function Dartboard({ className }: { className?: string }) {
  const step = (Math.PI * 2) / 20;
  return (
    <svg className={className} viewBox="-110 -110 220 220" aria-hidden>
      <circle r="108" fill="#0b0a09" />
      {ORDER.map((n, i) => {
        const a1 = i * step - step / 2;
        const a2 = a1 + step;
        const dark = i % 2 === 0;
        const base = dark ? "#16130f" : "#e8dcc2";
        const ring = dark ? "#c8372a" : "#1c8a50";
        const la = i * step;
        return (
          <g key={n}>
            <path d={arc(62, 99, a1, a2)} fill={ring} />
            <path d={arc(62, 92, a1, a2)} fill={base} />
            <path d={arc(55, 62, a1, a2)} fill={ring} />
            <path d={arc(10, 55, a1, a2)} fill={base} />
            <text
              x={Math.sin(la) * 104}
              y={-Math.cos(la) * 104 + 2.5}
              fontSize="7"
              textAnchor="middle"
              fill="#efe6d2"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight={700}
            >
              {n}
            </text>
          </g>
        );
      })}
      <circle r="10" fill="#1c8a50" />
      <circle r="4.5" fill="#c8372a" />
      <circle r="99" fill="none" stroke="#2a2520" strokeWidth="0.6" />
    </svg>
  );
}
