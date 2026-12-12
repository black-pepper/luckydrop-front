import { useState, useEffect } from "react";

interface DrawBoxProps {
  onComplete: () => void;
}

const emojis = ["🎁", "🎀", "🎊", "🎈", "⭐", "💎", "🌟", "🍀"];

const DrawBox = ({ onComplete }: DrawBoxProps) => {
  const [phase, setPhase] = useState<"ready" | "shaking" | "opening">("ready");
  const [currentEmoji, setCurrentEmoji] = useState("🎁");

  useEffect(() => {
    if (phase === "shaking") {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
      const interval = setInterval(() => {
        if (!reducedMotion.matches) {
          setCurrentEmoji(emojis[Math.floor(Math.random() * emojis.length)]);
        }
      }, 100);

      const timer = setTimeout(() => {
        clearInterval(interval);
        setPhase("opening");
      }, 1800);

      return () => {
        clearInterval(interval);
        clearTimeout(timer);
      };
    }

    if (phase === "opening") {
      const timer = setTimeout(onComplete, 500);
      return () => clearTimeout(timer);
    }
  }, [phase, onComplete]);

  const handleDraw = () => {
    if (phase === "ready") setPhase("shaking");
  };

  return (
    <div className="flex flex-col items-center gap-8 w-full max-w-sm mx-auto">
      <p className="text-muted-foreground font-semibold text-sm">
        {phase === "ready" && "아래 상자를 터치하세요!"}
        {phase === "shaking" && "두근두근... 🥁"}
        {phase === "opening" && "결과를 확인하세요!"}
      </p>

      <button
        onClick={handleDraw}
        disabled={phase !== "ready"}
        className={`
          w-40 h-40 rounded-2xl flex items-center justify-center text-7xl
          transition-colors cursor-pointer select-none
          ${phase === "ready" ? "bg-lemon/60 hover:bg-lemon/80 shadow-[var(--shadow-card)]" : ""}
          ${phase === "shaking" ? "bg-peach/60 animate-sparkle" : ""}
          ${phase === "opening" ? "bg-lavender/60" : ""}
          disabled:cursor-default
        `}
      >
        <span className={phase === "shaking" ? "animate-shake" : phase === "opening" ? "animate-pop" : "animate-float"}>
          {phase === "opening" ? "✨" : currentEmoji}
        </span>
      </button>

      <div aria-hidden="true" className={phase === "ready" ? "flex gap-1.5" : "invisible flex gap-1.5"}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className={`w-2 h-2 rounded-full bg-primary/30${phase === "ready" ? " animate-float" : ""}`}
            style={{ animationDuration: "2s", animationDelay: `${i * 0.3}s` }}
          />
        ))}
      </div>
    </div>
  );
};

export default DrawBox;
