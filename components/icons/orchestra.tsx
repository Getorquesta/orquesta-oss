// Orquesta's own icon set — drawn on a 24px grid, stroke-based, so they sit
// next to lucide icons without looking borrowed. Each one is an orchestra
// object standing in for a product concept:
//
//   Score        — a project (the piece being played)
//   Ensemble     — the live grid (every player on stage at once)
//   Metronome    — an agent (the machine keeping time)
//   BeatPattern  — the mesh (the conductor's 3/4 pattern linking beats)
//   MusicStand   — templates (an arrangement ready on the stand)
//   Baton        — the lead / hub agent
//   TuningFork   — settings and health

import type { SVGProps } from 'react'

export type OrchestraIconProps = SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string }

function Svg({ size = 24, strokeWidth = 1.75, children, ...props }: OrchestraIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

/** A folded score sheet with a quaver on it. */
export function ScoreIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <path d="M6 3h8.5L19 7.5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v5h5" />
      <path d="M8 11.5h3" opacity={0.55} />
      <ellipse cx="10.2" cy="17.2" rx="1.9" ry="1.5" transform="rotate(-20 10.2 17.2)" fill="currentColor" stroke="none" />
      <path d="M11.9 16.6V11l3.1 1.6" />
    </Svg>
  )
}

/** Four players on stage: four seats, each with a note. */
export function EnsembleIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="8" height="8" rx="2" />
      <rect x="13" y="3" width="8" height="8" rx="2" />
      <rect x="3" y="13" width="8" height="8" rx="2" />
      <rect x="13" y="13" width="8" height="8" rx="2" />
      <circle cx="7" cy="7" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="17" cy="7" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="7" cy="17" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="17" cy="17" r="1.25" fill="currentColor" stroke="none" />
    </Svg>
  )
}

/** A metronome mid-swing. */
export function MetronomeIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <path d="M9.6 3h4.8l4.1 16.6a1.1 1.1 0 0 1-1.07 1.4H6.57a1.1 1.1 0 0 1-1.07-1.4Z" />
      <path d="M7.3 16.5h9.4" opacity={0.55} />
      <path d="M12 16.5 16.4 6.8" />
      <rect x="13.6" y="9.4" width="2.6" height="2" rx="0.6" transform="rotate(24 14.9 10.4)" fill="currentColor" stroke="none" />
    </Svg>
  )
}

/** The conductor's 3/4 beat pattern: three beats joined by the baton's path. */
export function BeatPatternIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4.5C11.2 9 8.6 14 5.5 17.5" />
      <path d="M5.5 17.5C9.5 17 15 16.4 18.5 15" />
      <path d="M18.5 15C17.6 11 15 7 12 4.5" opacity={0.55} />
      <circle cx="12" cy="4.5" r="2" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="17.5" r="2" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="15" r="2" fill="currentColor" stroke="none" />
    </Svg>
  )
}

/** A music stand holding an arrangement. */
export function MusicStandIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 4h15l-1.8 7.5H6.3Z" />
      <path d="M8 6.8h8M8.6 9h4.4" opacity={0.55} />
      <path d="M12 11.5V19" />
      <path d="M7.5 21 12 19l4.5 2" />
    </Svg>
  )
}

/** A conductor's baton with a flick of motion at the tip. */
export function BatonIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <path d="M6.5 17.5 18 6" />
      <path d="M3.6 20.4a2 2 0 0 1 0-2.8l1.5-1.5a2 2 0 0 1 2.8 2.8l-1.5 1.5a2 2 0 0 1-2.8 0Z" fill="currentColor" />
      <path d="M17 2.8c1.6.3 3 1.3 3.9 2.7" opacity={0.6} />
      <path d="M20.6 8.4c.4-.9.5-1.9.3-2.9" opacity={0.6} />
    </Svg>
  )
}

/** A tuning fork with its vibration. */
export function TuningForkIcon(props: OrchestraIconProps) {
  return (
    <Svg {...props}>
      <path d="M9 3v7a3 3 0 0 0 6 0V3" />
      <path d="M12 13v8" />
      <path d="M5.5 5.5c-.7 1-.7 2.5 0 3.5M18.5 5.5c.7 1 .7 2.5 0 3.5" opacity={0.6} />
    </Svg>
  )
}
