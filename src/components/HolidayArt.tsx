import type { Scene } from "@/lib/holidays";

/**
 * The drawings for each holiday scene, one for the left corner and one for the right.
 * Both are 240 x 100 and stand on the bottom edge. The main subject sits near the outer edge,
 * because phones only show about the outer third.
 */
export function SceneArt({ scene, side, className }: { scene: Scene; side: "left" | "right"; className?: string }) {
  const Art = ART[scene]?.[side === "left" ? 0 : 1];
  if (!Art) return null;
  return (
    <svg viewBox="0 0 240 100" preserveAspectRatio={side === "left" ? "xMinYMax slice" : "xMaxYMax slice"} className={className} aria-hidden="true">
      <Art />
    </svg>
  );
}

// ─────────────── Christmas: snowy pines and a snowman in a hard hat ───────────────

function Pine({ x, h, lit }: { x: number; h: number; lit?: boolean }) {
  const s = h / 80;
  return (
    <g transform={`translate(${x} ${94 - h}) scale(${s})`}>
      <rect x="-4" y="68" width="8" height="14" fill="#5b3a1e" />
      <path d="M0 0 L16 26 H8 L24 48 H13 L31 72 H-31 L-13 48 H-24 L-8 26 H-16 Z" fill="#1f7a45" />
      <path d="M0 0 L16 26 H10 Q5 20 0 25 Q-5 20 -10 26 H-16 Z M8 26 L24 48 H17 Q10 40 4 47 Q10 38 8 26 Z M-13 48 L-31 72 H-24 Q-16 62 -9 71 Q-12 58 -13 48 Z" fill="#ffffff" fillOpacity="0.9" />
      {lit ? [[-9, 40, "#ffd166"], [6, 34, "#ef4444"], [12, 58, "#ffd166"], [-4, 60, "#ef4444"], [-19, 66, "#60a5fa"], [22, 68, "#60a5fa"]].map(([cx, cy, c], i) => (
        <circle key={i} cx={cx} cy={cy} r="2.8" fill={String(c)} className="holiday-bulb" style={{ animationDelay: `${i * -0.7}s` }} />
      )) : null}
      {lit ? <path d="M0 -9 L2.4 -3 L9 -3 L4 1 L6 7 L0 3 L-6 7 L-4 1 L-9 -3 L-2.4 -3 Z" fill="#ffd166" /> : null}
    </g>
  );
}
const ChristmasLeft = () => (
  <>
    <Pine x={92} h={52} /><Pine x={128} h={38} /><Pine x={42} h={78} lit />
    <path d="M0 90 Q50 78 110 90 T240 94 V100 H0 Z" fill="#ffffff" />
  </>
);
const ChristmasRight = () => (
  <>
    <Pine x={118} h={40} /><Pine x={150} h={58} />
    <path d="M240 88 Q190 78 130 90 T0 95 V100 H240 Z" fill="#ffffff" />
    <path d="M181 56 L163 44 M163 44 l-1 -7 M163 44 l-7 1 M221 56 L236 42 M236 42 l0 -7" stroke="#7c4a21" strokeWidth="2.4" strokeLinecap="round" fill="none" />
    <circle cx="201" cy="77" r="19" fill="#ffffff" stroke="#cbd5e1" /><circle cx="201" cy="51" r="14" fill="#ffffff" stroke="#cbd5e1" /><circle cx="201" cy="31" r="11" fill="#ffffff" stroke="#cbd5e1" />
    <path d="M189 40 Q201 47 213 40 L213 45 Q201 51 189 45 Z M208 45 l7 14 l-6 1 l-5 -13 Z" fill="#dc2626" />
    <circle cx="197" cy="30" r="1.6" fill="#0f172a" /><circle cx="206" cy="30" r="1.6" fill="#0f172a" /><path d="M201 33 L190 36 L201 36 Z" fill="#f97316" />
    <circle cx="201" cy="56" r="1.6" fill="#0f172a" /><circle cx="201" cy="70" r="1.8" fill="#0f172a" /><circle cx="201" cy="79" r="1.8" fill="#0f172a" />
    <path d="M189 24 Q189 11 201 11 Q213 11 213 24 Z" fill="#ec6128" /><path d="M198.5 9.5 h5 v14 h-5 Z" fill="#d4521c" /><rect x="185" y="22.5" width="32" height="3.5" rx="1.7" fill="#d4521c" />
  </>
);

// ─────────────── New Year: the Toronto skyline under fireworks ───────────────

function Burst({ x, y, r, c, delay }: { x: number; y: number; r: number; c: string; delay: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="holiday-burst" style={{ animationDelay: `${delay}s` }} stroke={c} strokeWidth="1.8" strokeLinecap="round">
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          const p = (k: number) => (Math.round(k * r * 10) / 10);
          return <g key={i}><line x1={p(Math.cos(a) * 0.35)} y1={p(Math.sin(a) * 0.35)} x2={p(Math.cos(a) * 0.8)} y2={p(Math.sin(a) * 0.8)} /><circle cx={p(Math.cos(a))} cy={p(Math.sin(a))} r="0.9" fill={c} /></g>;
        })}
      </g>
    </g>
  );
}
function Towers({ list }: { list: [number, number, number][] }) {
  return (
    <>
      {list.map(([x, w, h], k) => (
        <g key={x}>
          <rect x={x} y={100 - h} width={w} height={h} fill={k % 2 ? "#3f3f4a" : "#50505e"} />
          {Array.from({ length: Math.floor((h - 6) / 8) * 2 }, (_, i) => ((i * 5 + k) % 3 ? <rect key={i} x={x + 3 + (i % 2) * (w - 9)} y={100 - h + 5 + Math.floor(i / 2) * 8} width="3" height="3.5" fill="#ffd166" fillOpacity="0.85" /> : null))}
        </g>
      ))}
    </>
  );
}
const NewYearLeft = () => (
  <>
    <Burst x={78} y={27} r={20} c="#ffd166" delay={0} /><Burst x={15} y={22} r={14} c="#f472b6" delay={-1.4} /><Burst x={132} y={36} r={14} c="#7dd3fc" delay={-2.3} />
    <Towers list={[[0, 18, 38], [18, 16, 26], [56, 18, 44], [74, 20, 30], [94, 16, 40], [110, 22, 22], [132, 16, 30], [148, 20, 16]]} />
    <path d="M44 100 L46.3 38 H47.7 L50 100 Z" fill="#a1a1aa" /><path d="M41 38 Q47 32 53 38 L51 43 H43 Z" fill="#d4d4d8" /><rect x="41" y="37.5" width="12" height="1.8" fill="#ef4444" /><path d="M46 34 L47 8 L48 34 Z" fill="#d4d4d8" />
  </>
);
const NewYearRight = () => (
  <>
    <Burst x={206} y={28} r={22} c="#fde68a" delay={-0.8} /><Burst x={150} y={24} r={15} c="#f472b6" delay={-2.6} /><Burst x={108} y={40} r={12} c="#7dd3fc" delay={-1.7} />
    <Towers list={[[70, 20, 14], [90, 16, 28], [106, 20, 20], [126, 18, 38], [144, 20, 26], [164, 16, 44], [180, 20, 30], [200, 18, 40], [218, 22, 24]]} />
  </>
);

// ─────────────── Canada Day: the flag ───────────────

function Maple({ x, y, size, fill }: { x: number; y: number; size: number; fill: string }) {
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="-2015 -2000 4030 4030">
      <path fill={fill} d="m-90 2030 45-863a95 95 0 0 0-111-98l-859 151 116-320a65 65 0 0 0-20-73l-941-762 212-99a65 65 0 0 0 34-79l-186-572 542 115a65 65 0 0 0 73-38l105-247 423 454a65 65 0 0 0 111-57l-204-1052 327 189a65 65 0 0 0 91-27l332-652 332 652a65 65 0 0 0 91 27l327-189-204 1052a65 65 0 0 0 111 57l423-454 105 247a65 65 0 0 0 73 38l542-115-186 572a65 65 0 0 0 34 79l212 99-941 762a65 65 0 0 0-20 73l116 320-859-151a95 95 0 0 0-111 98l45 863z" />
    </svg>
  );
}
const CanadaLeft = () => (
  <>
    <rect width="92" height="100" fill="var(--color-accent-500)" /><Maple x={15} y={18} size={64} fill="#ffffff" />
    <Maple x={112} y={54} size={26} fill="var(--color-accent-500)" /><Maple x={152} y={22} size={18} fill="var(--color-accent-500)" />
  </>
);
const CanadaRight = () => (
  <>
    <rect x="148" width="92" height="100" fill="var(--color-accent-500)" /><Maple x={161} y={18} size={64} fill="#ffffff" />
    <Maple x={102} y={54} size={26} fill="var(--color-accent-500)" /><Maple x={70} y={22} size={18} fill="var(--color-accent-500)" />
  </>
);

// ─────────────── Thanksgiving: pumpkins, wheat and a turkey ───────────────

function Pumpkin({ x, y, s, face }: { x: number; y: number; s: number; face?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-3 -17 Q-4 -26 5 -28 L8 -24 Q2 -23 3 -17 Z" fill="#4d7c0f" />
      <ellipse cx="-14" cy="0" rx="12" ry="16" fill="#ea700c" /><ellipse cx="14" cy="0" rx="12" ry="16" fill="#ea700c" />
      <ellipse cx="-7" cy="0" rx="11" ry="17.5" fill="#f58220" /><ellipse cx="7" cy="0" rx="11" ry="17.5" fill="#f58220" /><ellipse cx="0" cy="0" rx="8" ry="18" fill="#fb9a3c" />
      {face ? <path className="holiday-bulb" d="M-12 -4 L-7 -11 L-2 -4 Z M12 -4 L7 -11 L2 -4 Z M-14 3 L-8 6 L-5 3 L0 7 L5 3 L8 6 L14 3 Q8 15 0 15 Q-8 15 -14 3 Z" fill="#fff1a8" /> : null}
    </g>
  );
}
function Wheat({ x, lean, h }: { x: number; lean: number; h: number }) {
  return (
    <g transform={`translate(${x} 96) rotate(${lean})`}>
      <path d={`M0 0 V${-h}`} stroke="#d9a441" strokeWidth="1.6" />
      {Array.from({ length: 5 }, (_, i) => <g key={i} fill="#f2c14e"><ellipse cx="-3" cy={-h + i * 6} rx="2.3" ry="4.2" transform={`rotate(-28 -3 ${-h + i * 6})`} /><ellipse cx="3" cy={-h + i * 6} rx="2.3" ry="4.2" transform={`rotate(28 3 ${-h + i * 6})`} /></g>)}
      <ellipse cx="0" cy={-h - 5} rx="2.2" ry="4.5" fill="#f2c14e" />
    </g>
  );
}
const HarvestLeft = () => (
  <>
    <path d="M0 74 Q70 52 150 82 T240 96 V100 H0 Z" fill="#8a5a1c" fillOpacity="0.7" />
    <Wheat x={10} lean={-8} h={68} /><Wheat x={20} lean={2} h={76} /><Wheat x={32} lean={12} h={66} /><Wheat x={104} lean={6} h={42} /><Wheat x={113} lean={16} h={36} />
    <Pumpkin x={84} y={82} s={0.75} /><Pumpkin x={46} y={76} s={1.15} />
    <path d="M0 95 Q90 89 240 97 V100 H0 Z" fill="#5c3a12" />
  </>
);
const HarvestRight = () => (
  <>
    <path d="M240 72 Q170 54 90 84 T0 96 V100 H240 Z" fill="#8a5a1c" fillOpacity="0.7" />
    <Pumpkin x={132} y={84} s={0.65} /><Wheat x={112} lean={-14} h={38} />
    {[-72, -48, -24, 0, 24, 48, 72].map((a, i) => <g key={a} transform={`rotate(${a} 198 70)`}><ellipse cx="198" cy="40" rx="9" ry="26" fill={["#b91c1c", "#ea700c", "#facc15"][i % 3]} /><ellipse cx="198" cy="24" rx="4.5" ry="7" fill="#fff7e0" fillOpacity="0.7" /></g>)}
    <path d="M192 90 v7 M204 90 v7" stroke="#ea700c" strokeWidth="2.5" strokeLinecap="round" />
    <ellipse cx="198" cy="75" rx="18" ry="19" fill="#7a4318" /><ellipse cx="198" cy="80" rx="11" ry="12" fill="#a0622d" /><circle cx="198" cy="53" r="9.5" fill="#7a4318" />
    <circle cx="194.5" cy="51" r="1.9" fill="#ffffff" /><circle cx="201.5" cy="51" r="1.9" fill="#ffffff" /><circle cx="194.5" cy="51.3" r="1" fill="#0f172a" /><circle cx="201.5" cy="51.3" r="1" fill="#0f172a" /><path d="M195 55 H201 L198 60 Z" fill="#fbbf24" /><path d="M199.5 57 q4 3 1 8 q-3 -2 -1 -8" fill="#dc2626" />
    <path d="M240 95 Q150 89 0 97 V100 H240 Z" fill="#5c3a12" />
  </>
);

// ─────────────── Halloween: haunted house, bats and jack-o'-lanterns ───────────────

function Bat({ x, y, s, delay }: { x: number; y: number; s: number; delay: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path className="holiday-bat" style={{ animationDelay: `${delay}s` }} fill="#0b0614" d="M0 -3 L2 -6 L3.5 -2 Q9 -8 18 -5 Q14 -2 14 3 Q10 0 7 4 Q4 2 0 7 Q-4 2 -7 4 Q-10 0 -14 3 Q-14 -2 -18 -5 Q-9 -8 -3.5 -2 L-2 -6 Z" />
    </g>
  );
}
const HalloweenLeft = () => (
  <>
    <circle cx="66" cy="36" r="29" fill="#ffe9a8" /><circle cx="57" cy="29" r="4.5" fill="#f3d583" /><circle cx="78" cy="42" r="3" fill="#f3d583" />
    <path d="M12 100 V54 L8 54 L24 32 L40 54 H37 V62 H44 V44 L40 44 L55 18 L70 44 H67 V62 H78 V56 L74 56 L85 42 L96 56 H93 V100 Z" fill="#0b0614" />
    <g fill="#ffb02e" className="holiday-bulb"><path d="M20 66 v-7 q4 -5 8 0 v7 Z M51 56 v-8 q4 -5 8 0 v8 Z M81 72 v-7 q3.5 -4 7 0 v7 Z M46 78 h6 v-7 h-6 Z M60 78 h6 v-7 h-6 Z" /></g>
    <Bat x={104} y={24} s={0.8} delay={0} /><Bat x={130} y={42} s={0.55} delay={-0.4} />
    <path d="M0 96 Q80 88 240 97 V100 H0 Z" fill="#0b0614" />
    <g stroke="#0b0614" strokeWidth="2">{[104, 114, 124, 134].map((x) => <path key={x} d={`M${x} 98 V80 l2 -4 l2 4 V98`} fill="#0b0614" />)}<path d="M102 85 H140 M102 91 H140" /></g>
  </>
);
const HalloweenRight = () => (
  <>
    <path d="M226 100 Q230 66 222 44 Q214 28 196 22 M222 46 Q232 30 240 26 M224 60 Q206 50 188 52 M208 27 Q204 16 208 8 M200 51 Q194 42 184 40 M228 74 Q236 62 240 60" stroke="#0b0614" strokeWidth="5" strokeLinecap="round" fill="none" />
    <Bat x={164} y={24} s={0.95} delay={-0.2} /><Bat x={126} y={44} s={0.6} delay={-0.6} />
    <path d="M240 95 Q160 88 0 97 V100 H240 Z" fill="#0b0614" />
    <Pumpkin x={194} y={78} s={1.1} face /><Pumpkin x={150} y={85} s={0.7} face />
  </>
);

const ART: Partial<Record<Scene, [() => React.JSX.Element, () => React.JSX.Element]>> = {
  christmas: [ChristmasLeft, ChristmasRight],
  fireworks: [NewYearLeft, NewYearRight],
  canada: [CanadaLeft, CanadaRight],
  harvest: [HarvestLeft, HarvestRight],
  halloween: [HalloweenLeft, HalloweenRight],
};
