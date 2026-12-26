import { Slot } from "@radix-ui/react-slot";
import { RefreshCw, Sparkles, User, type LucideIcon } from "lucide-react";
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

export function ParticipantIcon({ children }: { children: ReactNode }) {
  return (
    <div className="animate-float w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
      {children}
    </div>
  );
}

export function PrimaryAction({ asChild = false, className = "", ...props }: ComponentProps<"button"> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className={`w-full h-14 rounded-2xl bg-primary text-primary-foreground font-bold text-lg shadow-[var(--shadow-soft)] hover:brightness-105 disabled:opacity-50 disabled:pointer-events-none transition-[background-color,border-color,color,filter] ${className}`}
      {...props}
    />
  );
}

export function ResultIcon({ icon: Icon = Sparkles }: { icon?: LucideIcon }) {
  return (
    <div className="flex justify-center">
      <div className="animate-pop w-14 h-14 rounded-2xl bg-card/80 flex items-center justify-center">
        <Icon className="w-7 h-7 text-primary" />
      </div>
    </div>
  );
}

export function StateText({ children }: { children: ReactNode }) {
  return <div className="space-y-2">{children}</div>;
}

export function ParticipantHeader({ userName }: { userName?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-12 h-12 shrink-0 rounded-2xl bg-secondary/40 flex items-center justify-center">
        <User className="w-6 h-6 text-secondary-foreground" />
      </div>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-sm text-muted-foreground">환영해요!</p>
        {userName !== undefined && <p className="text-xl font-extrabold text-card-foreground">{userName} 님</p>}
      </div>
    </div>
  );
}

export function NewCodeAction({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
    >
      <RefreshCw className="w-3.5 h-3.5" />
      새 코드 입력
    </button>
  );
}

export function BackAction({ children, asChild = false, ...props }: ComponentProps<"button"> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className="w-full h-12 rounded-2xl bg-muted text-muted-foreground font-semibold hover:bg-muted/80 transition-colors flex items-center justify-center gap-1.5"
      {...props}
    >
      {children}
    </Component>
  );
}
