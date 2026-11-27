import { useEffect, useRef, useState } from 'react';

/** Matches the CSS animation length in styles.css (.splash-page and .splash-name). */
export const SPLASH_MS = 600;
/** Matches the splash fade-out and the main page's fade-in in styles.css. */
export const SPLASH_FADE_MS = 300;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface Props {
  /** true once whenReady() has resolved */
  done: boolean;
  /** Called once the animation and startup are both done: show the main page behind the splash. */
  onFinished: () => void;
  /** Called when the splash has faded out and can be removed. */
  onGone?: () => void;
}

export function Splash({ done, onFinished, onGone }: Props) {
  const [reducedMotion] = useState(prefersReducedMotion);
  const [animationDone, setAnimationDone] = useState(reducedMotion);
  const [leaving, setLeaving] = useState(false);
  const fired = useRef(false);

  useEffect(() => {
    if (animationDone) return;
    const t = setTimeout(() => setAnimationDone(true), SPLASH_MS);
    // A key press skips the rest of the drop (a click does too, below).
    const skip = () => setAnimationDone(true);
    window.addEventListener('keydown', skip);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', skip);
    };
  }, [animationDone]);

  useEffect(() => {
    if (animationDone && done && !fired.current) {
      fired.current = true;
      onFinished();
      setLeaving(true);
    }
  }, [animationDone, done, onFinished]);

  useEffect(() => {
    if (!leaving) return;
    if (reducedMotion) {
      onGone?.();
      return;
    }
    const t = setTimeout(() => onGone?.(), SPLASH_FADE_MS);
    return () => clearTimeout(t);
  }, [leaving, reducedMotion, onGone]);

  return (
    <div
      className={leaving ? 'splash splash-leaving' : 'splash'}
      onClick={() => setAnimationDone(true)}
    >
      {/* The app icon's folder and page (assets/icon/icon.svg) without its tile. */}
      <svg
        className="splash-icon"
        viewBox="15 10 70 72"
        role="img"
        aria-label="Spec Vault"
      >
        <path
          d="M19 31Q19 27 23 27H39L45 33H77Q81 33 81 37V75Q81 79 77 79H23Q19 79 19 75Z"
          fill="#eab49d"
        />
        <g className="splash-page">
          <g transform="rotate(-7 51 42)">
            <rect
              x="35"
              y="17"
              width="32"
              height="42"
              rx="3"
              fill="#fffdf8"
              stroke="#d26b47"
              strokeWidth="2.5"
            />
            <path
              d="M41 27H61M41 34H55"
              stroke="#d26b47"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
        </g>
        <path
          d="M17 47Q17 44 20 44H80Q83 44 83 47L80 76Q79.5 79 76 79H24Q20.5 79 20 76Z"
          fill="#d26b47"
        />
      </svg>
      <div className="splash-name" aria-hidden="true">
        Spec Vault
      </div>
    </div>
  );
}
