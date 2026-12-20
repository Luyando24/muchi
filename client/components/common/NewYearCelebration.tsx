import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { claimNewYearGreeting, type NewYearGreeting } from "@/lib/newYearGreeting";

const SHOW_DELAY_MS = 450;
const AUTO_DISMISS_MS = 9000;
const FADE_OUT_MS = 420;

const CONFETTI_COLORS = ["#e7b74a", "#f6ecd2", "#e8795a", "#5b8def", "#4fb3a5"];

type ConfettiPiece = {
  left: number;
  delay: number;
  duration: number;
  width: number;
  height: number;
  drift: number;
  spin: number;
  color: string;
  radius: string;
  opacity: number;
};

type ConfettiStyle = React.CSSProperties & {
  "--ny-drift": string;
  "--ny-spin": string;
  "--ny-opacity": string;
};

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildConfetti(seed: number, count = 64): ConfettiPiece[] {
  const random = mulberry32(seed);
  const pieces: ConfettiPiece[] = [];
  for (let i = 0; i < count; i += 1) {
    const isCircle = random() > 0.72;
    const width = 6 + Math.round(random() * 5);
    const height = isCircle ? width : 8 + Math.round(random() * 9);
    pieces.push({
      left: random() * 100,
      delay: random() * 2.4,
      duration: 3.2 + random() * 2.4,
      width,
      height,
      drift: Math.round((random() - 0.5) * 180),
      spin: Math.round(360 + random() * 900) * (random() > 0.5 ? 1 : -1),
      color: CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)],
      radius: isCircle ? "999px" : "2px",
      opacity: 0.65 + random() * 0.3,
    });
  }
  return pieces;
}

export default function NewYearCelebration() {
  const [greeting, setGreeting] = useState<NewYearGreeting | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const autoDismissRef = useRef<number | null>(null);
  const fadeOutRef = useRef<number | null>(null);

  useEffect(() => {
    const showTimer = window.setTimeout(() => {
      const claimed = claimNewYearGreeting();
      if (claimed) setGreeting(claimed);
    }, SHOW_DELAY_MS);
    return () => window.clearTimeout(showTimer);
  }, []);

  const dismiss = useCallback(() => {
    if (autoDismissRef.current !== null) {
      window.clearTimeout(autoDismissRef.current);
      autoDismissRef.current = null;
    }
    setIsLeaving(true);
    if (fadeOutRef.current === null) {
      fadeOutRef.current = window.setTimeout(() => {
        setGreeting(null);
        fadeOutRef.current = null;
      }, FADE_OUT_MS);
    }
  }, []);

  useEffect(() => {
    if (!greeting) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", handleKeyDown);
    autoDismissRef.current = window.setTimeout(dismiss, AUTO_DISMISS_MS);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (autoDismissRef.current !== null) {
        window.clearTimeout(autoDismissRef.current);
        autoDismissRef.current = null;
      }
      if (fadeOutRef.current !== null) {
        window.clearTimeout(fadeOutRef.current);
        fadeOutRef.current = null;
      }
    };
  }, [greeting, dismiss]);

  const confetti = useMemo(
    () => (greeting ? buildConfetti(greeting.year) : []),
    [greeting]
  );

  if (!greeting) return null;

  return (
    <div
      className={`ny-overlay${isLeaving ? " ny-overlay--leaving" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Happy New Year ${greeting.year}`}
      onClick={dismiss}
    >
      <div className="ny-bursts" aria-hidden="true">
        <span className="ny-burst ny-burst--1" />
        <span className="ny-burst ny-burst--2" />
        <span className="ny-burst ny-burst--3" />
      </div>
      <div className="ny-confetti" aria-hidden="true">
        {confetti.map((piece, index) => (
          <span
            key={index}
            className="ny-confetti-piece"
            style={
              {
                left: `${piece.left}%`,
                width: `${piece.width}px`,
                height: `${piece.height}px`,
                backgroundColor: piece.color,
                borderRadius: piece.radius,
                animationDelay: `${piece.delay}s`,
                animationDuration: `${piece.duration}s`,
                "--ny-drift": `${piece.drift}px`,
                "--ny-spin": `${piece.spin}deg`,
                "--ny-opacity": String(piece.opacity),
              } as ConfettiStyle
            }
          />
        ))}
      </div>
      <div className="ny-card" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          className="ny-close"
          onClick={dismiss}
          aria-label="Dismiss New Year greeting"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <p className="ny-title">Happy New Year</p>
        <p className="ny-year">{greeting.year}</p>
        <p className="ny-message">Wishing you a bright year ahead from all of us at MUCHI.</p>
        <button type="button" className="ny-button" onClick={dismiss}>
          Continue
        </button>
      </div>
    </div>
  );
}
