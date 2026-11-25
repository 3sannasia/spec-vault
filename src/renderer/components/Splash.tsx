import { useEffect, useRef, useState } from 'react';

/** Matches the CSS animation length in styles.css (draw 1.1 s + fill 0.4 s). */
export const SPLASH_MS = 1500;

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
      <svg className="splash-svg" viewBox="0 0 600 200" role="img" aria-label="Spec Vault">
        <text className="splash-text" x="50%" y="58%" textAnchor="middle" dominantBaseline="middle">
          Spec Vault
        </text>
      </svg>
    </div>
  );
}
