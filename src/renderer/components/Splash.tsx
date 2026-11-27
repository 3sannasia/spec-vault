import { useEffect, useRef, useState } from 'react';

/** Matches the CSS animation length in styles.css (.splash-page and .splash-name). */
export const SPLASH_MS = 600;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface Props {
  /** true once whenReady() has resolved */
  done: boolean;
  onFinished: () => void;
}

export function Splash({ done, onFinished }: Props) {
  const [animationDone, setAnimationDone] = useState(prefersReducedMotion);
  const fired = useRef(false);

  useEffect(() => {
    if (animationDone) return;
    const t = setTimeout(() => setAnimationDone(true), SPLASH_MS);
    return () => clearTimeout(t);
  }, [animationDone]);

  useEffect(() => {
    if (animationDone && done && !fired.current) {
      fired.current = true;
      onFinished();
    }
  }, [animationDone, done, onFinished]);

  return (
    <div className="splash">
      {/* The app icon's folder and page (assets/icon/icon.svg) without its tile. */}
      <svg className="splash-icon" viewBox="15 10 70 72" role="img" aria-label="Spec Vault">
        <path d="M19 31Q19 27 23 27H39L45 33H77Q81 33 81 37V75Q81 79 77 79H23Q19 79 19 75Z" fill="#eab49d" />
        <g className="splash-page">
          <g transform="rotate(-7 51 42)">
            <rect x="35" y="17" width="32" height="42" rx="3" fill="#fffdf8" stroke="#d26b47" strokeWidth="2.5" />
            <path d="M41 27H61M41 34H55" stroke="#d26b47" strokeWidth="2.5" strokeLinecap="round" />
          </g>
        </g>
        <path d="M17 47Q17 44 20 44H80Q83 44 83 47L80 76Q79.5 79 76 79H24Q20.5 79 20 76Z" fill="#d26b47" />
      </svg>
      <div className="splash-name" aria-hidden="true">
        Spec Vault
      </div>
    </div>
  );
}
