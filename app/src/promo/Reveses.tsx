/*
  El revés de las cartas: animales felices en trazo blanco sobre los
  colores de la marca, con un marco de adorno y destellos, al estilo de
  una carta de tarot simpática. Seis dibujos que se alternan en el mazo.

  Van en SVG, dibujados acá: pesan casi nada y se ven nítidos en
  cualquier pantalla. El dibujo es de 200 × 300 (proporción de carta).
*/

const FONDOS = ['#8d0b7b', '#611255', '#3c6e1e', '#8d0b7b', '#611255', '#3c6e1e']
const TRAZO = '#ffffff'
const ROSA = '#f29fe1'
const VERDE = '#b0da85'

export const CANTIDAD_DE_REVESES = 6

/** Destello de cuatro puntas. */
function Destello({ x, y, s, o = 0.9 }: { x: number; y: number; s: number; o?: number }) {
  const d = `M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z`
  return <path d={d} fill={TRAZO} opacity={o} />
}

function Corazon({ x, y, s = 1, color = ROSA }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 4C-6-3-12 1-9 6-7 9 0 13 0 13 0 13 7 9 9 6 12 1 6-3 0 4Z"
      fill={color}
    />
  )
}

function Huella({ x, y, s = 1, r = 0, color = TRAZO }: { x: number; y: number; s?: number; r?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} fill={color}>
      <ellipse cx="0" cy="6" rx="9" ry="7.5" />
      <ellipse cx="-10" cy="-5" rx="3.6" ry="4.6" />
      <ellipse cx="-3.6" cy="-10" rx="3.6" ry="4.6" />
      <ellipse cx="3.6" cy="-10" rx="3.6" ry="4.6" />
      <ellipse cx="10" cy="-5" rx="3.6" ry="4.6" />
    </g>
  )
}

/** Cara de perro feliz, centrada en (100, 150). */
export function CaraDePerro({ lengua = ROSA }: { lengua?: string }) {
  return (
    <g fill="none" stroke={TRAZO} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M66 126C46 116 38 148 50 172C56 182 66 174 67 160" />
      <path d="M134 126C154 116 162 148 150 172C144 182 134 174 133 160" />
      <ellipse cx="100" cy="150" rx="40" ry="37" />
      <path d="M81 145q6-8 12 0M107 145q6-8 12 0" />
      <ellipse cx="100" cy="160" rx="7" ry="5" fill={TRAZO} />
      <path d="M100 165v5M88 169q12 10 24 0" />
      <path d="M95 173q5 13 10 0" fill={lengua} stroke={lengua} strokeWidth="2" />
      <circle cx="76" cy="160" r="4" fill={ROSA} stroke="none" opacity="0.7" />
      <circle cx="124" cy="160" r="4" fill={ROSA} stroke="none" opacity="0.7" />
    </g>
  )
}

/** Cara de gato contento, centrada en (100, 150). */
export function CaraDeGato() {
  return (
    <g fill="none" stroke={TRAZO} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M66 136L67 98L93 120" />
      <path d="M134 136L133 98L107 120" />
      <path d="M72 124L72 108L84 118M128 124L128 108L116 118" stroke={ROSA} strokeWidth="2.4" />
      <ellipse cx="100" cy="152" rx="42" ry="34" />
      <path d="M80 148q7-8 14 0M106 148q7-8 14 0" />
      <path d="M96 158h8l-4 5z" fill={ROSA} stroke={ROSA} strokeWidth="2" />
      <path d="M92 166q4 5 8 0q4 5 8 0" />
      <path d="M58 154l-20-3M58 162l-19 4M142 154l20-3M142 162l19 4" strokeWidth="2.4" />
      <circle cx="78" cy="161" r="4" fill={ROSA} stroke="none" opacity="0.7" />
      <circle cx="122" cy="161" r="4" fill={ROSA} stroke="none" opacity="0.7" />
    </g>
  )
}

function Pelota({ x, y }: { x: number; y: number }) {
  return (
    <g fill="none" stroke={TRAZO} strokeWidth="3" strokeLinecap="round">
      <circle cx={x} cy={y} r="15" fill={VERDE} fillOpacity="0.35" />
      <path d={`M${x - 15} ${y - 2}q15 -9 30 0M${x - 13} ${y + 8}q13 -7 26 0`} />
    </g>
  )
}

function Ovillo({ x, y }: { x: number; y: number }) {
  return (
    <g fill="none" stroke={TRAZO} strokeWidth="2.8" strokeLinecap="round">
      <circle cx={x} cy={y} r="17" fill={ROSA} fillOpacity="0.35" />
      <path d={`M${x - 15} ${y - 6}q14 4 26 18M${x - 9} ${y - 14}q16 6 24 22M${x - 17} ${y + 4}q10 2 16 12`} />
      <path d={`M${x + 16} ${y + 6}c14 8 8 22 22 26`} />
    </g>
  )
}

function Plato() {
  return (
    <g fill="none" stroke={TRAZO} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      {/* hueso */}
      <g transform="translate(100 118) rotate(-14)">
        <path d="M-24-5h48M-24 5h48" />
        <circle cx="-27" cy="-6" r="6" />
        <circle cx="-27" cy="6" r="6" />
        <circle cx="27" cy="-6" r="6" />
        <circle cx="27" cy="6" r="6" />
      </g>
      {/* comida asomando */}
      <path d="M62 170q6-10 12 0q6-10 12 0q6-10 12 0q6-10 12 0q6-10 12 0q6-10 12 0q6-10 12 0" fill={VERDE} fillOpacity="0.35" />
      <path d="M52 170h96l-10 34h-76z" />
      <path d="M66 186h68" opacity="0.5" />
    </g>
  )
}

/** Gato durmiendo hecho un bollito, con las «z». */
function GatoDurmiendo() {
  return (
    <g fill="none" stroke={TRAZO} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M50 190c0-34 26-52 54-52c30 0 48 20 48 42c0 10-6 16-18 16H64c-9 0-14-2-14-6z" />
      <path d="M60 152l-2-24l18 14" />
      <path d="M88 142l6-22l10 22" />
      <path d="M66 166q5 4 10 0M84 166q5 4 10 0" />
      <path d="M120 196c18 0 34-6 36-22" />
      <path d="M130 108h12l-12 12h12M150 90h9l-9 9h9" strokeWidth="2.6" />
    </g>
  )
}

function Dibujo({ n }: { n: number }) {
  switch (n) {
    case 0:
      return (
        <>
          <CaraDePerro />
          <Corazon x={152} y={96} s={1.1} />
        </>
      )
    case 1:
      return (
        <>
          <CaraDeGato />
          <Corazon x={50} y={98} s={0.9} />
        </>
      )
    case 2:
      return (
        <>
          <g transform="translate(-14 -12) scale(0.9) translate(11 17)">
            <CaraDePerro />
          </g>
          <Pelota x={146} y={206} />
          <path d="M136 186l-6-6M150 186l2-8M160 194l7-4" stroke={TRAZO} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )
    case 3:
      return (
        <>
          <g transform="translate(14 -14) scale(0.88) translate(14 20)">
            <CaraDeGato />
          </g>
          <Ovillo x={58} y={204} />
        </>
      )
    case 4:
      return (
        <>
          <Plato />
          <Corazon x={60} y={100} s={0.8} />
          <Corazon x={144} y={94} s={1} color={VERDE} />
        </>
      )
    default:
      return (
        <>
          <GatoDurmiendo />
          <Huella x={70} y={232} s={0.7} r={-20} color={ROSA} />
          <Huella x={100} y={244} s={0.6} r={10} color={ROSA} />
          <Huella x={132} y={232} s={0.7} r={24} color={ROSA} />
        </>
      )
  }
}

/** El revés de una carta. `variante` elige el dibujo (se repite cada seis). */
export function Reves({ variante, className }: { variante: number; className?: string }) {
  const n = ((variante % CANTIDAD_DE_REVESES) + CANTIDAD_DE_REVESES) % CANTIDAD_DE_REVESES
  const fondo = FONDOS[n]
  return (
    <svg viewBox="0 0 200 300" className={className} role="img" aria-label="Carta boca abajo">
      <rect x="0" y="0" width="200" height="300" rx="16" fill={fondo} />
      {/* un brillo suave arriba */}
      <ellipse cx="100" cy="60" rx="110" ry="70" fill="#ffffff" opacity="0.06" />
      <rect x="10" y="10" width="180" height="280" rx="10" fill="none" stroke={TRAZO} strokeOpacity="0.55" strokeWidth="1.6" />
      <rect x="16" y="16" width="168" height="268" rx="7" fill="none" stroke={TRAZO} strokeOpacity="0.3" strokeWidth="1" strokeDasharray="2 4" />
      {/* adornos del marco: rombos en las esquinas y medialunas arriba y abajo */}
      {[
        [16, 16],
        [184, 16],
        [16, 284],
        [184, 284],
      ].map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x} ${y - 6}l6 6l-6 6l-6-6z`} fill={fondo} stroke={TRAZO} strokeOpacity="0.8" strokeWidth="1.4" />
      ))}
      <path d="M82 10q18 16 36 0" fill="none" stroke={TRAZO} strokeOpacity="0.7" strokeWidth="1.6" />
      <path d="M82 290q18-16 36 0" fill="none" stroke={TRAZO} strokeOpacity="0.7" strokeWidth="1.6" />
      <circle cx="100" cy="21" r="2.4" fill={TRAZO} opacity="0.8" />
      <circle cx="100" cy="279" r="2.4" fill={TRAZO} opacity="0.8" />
      {/* destellos */}
      <Destello x={42} y={52} s={7} />
      <Destello x={160} y={62} s={5} o={0.7} />
      <Destello x={34} y={236} s={5} o={0.7} />
      <Destello x={166} y={244} s={7} />
      <Destello x={150} y={36} s={3} o={0.6} />
      <Destello x={56} y={262} s={3} o={0.6} />
      <circle cx="62" cy="34" r="1.6" fill={TRAZO} opacity="0.6" />
      <circle cx="140" cy="266" r="1.6" fill={TRAZO} opacity="0.6" />
      <Dibujo n={n} />
    </svg>
  )
}

/** El dibujo solo (sin carta), para los botones de «¿Perro, gato u otro?». */
export function Icono({ que }: { que: 'perro' | 'gato' | 'otro' }) {
  return (
    <svg viewBox={que === 'otro' ? '70 110 60 60' : '40 85 120 120'} aria-hidden className="pr-icono">
      {que === 'perro' ? <CaraDePerro /> : que === 'gato' ? <CaraDeGato /> : <Huella x={100} y={142} s={1.6} />}
    </svg>
  )
}
