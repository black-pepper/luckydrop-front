import { Sparkles } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export function ParticipantCard({ children }: { children: ReactNode }) {
  return (
    <div className="w-full rounded-2xl bg-card p-6 shadow-[var(--shadow-card)] space-y-5">
      {children}
    </div>
  );
}

export function ResultSurface({ children, gradient = "from-mint/30 to-sky/30" }: { children: ReactNode; gradient?: string }) {
  return (
    <div className={`w-full rounded-2xl bg-gradient-to-br ${gradient} p-6 shadow-[var(--shadow-card)] text-center space-y-4`}>
      {children}
    </div>
  );
}

export function ParticipantIcon({ children, reduceMotion = false }: { children: ReactNode; reduceMotion?: boolean }) {
  return (
    <div className={`animate-float${reduceMotion ? " motion-reduce:animate-none!" : ""}`}>
      <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
        {children}
      </div>
    </div>
  );
}

export function PrimaryAction({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      className={`w-full h-14 rounded-2xl bg-primary text-primary-foreground font-bold text-lg shadow-[var(--shadow-soft)] hover:brightness-105 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none transition-all ${className}`}
      {...props}
    />
  );
}

export function ResultIcon({ reduceMotion = false }: { reduceMotion?: boolean }) {
  return (
    <div className="flex justify-center">
      <div className={`animate-pop w-14 h-14 rounded-2xl bg-card/80 flex items-center justify-center${reduceMotion ? " motion-reduce:animate-none!" : ""}`}>
        <Sparkles className="w-7 h-7 text-primary" />
      </div>
    </div>
  );
}

export function StateText({ children }: { children: ReactNode }) {
  return <div className="space-y-2">{children}</div>;
}
