import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

export default function ParticipantLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen flex flex-col px-4">
      {/* Decorative background */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none -z-10">
        <div className="absolute top-10 left-10 w-32 h-32 rounded-full bg-peach/20 blur-3xl" />
        <div className="absolute bottom-20 right-10 w-40 h-40 rounded-full bg-lavender/20 blur-3xl" />
        <div className="absolute top-1/2 left-1/3 w-24 h-24 rounded-full bg-mint/20 blur-3xl" />
      </div>

      <main className="flex-1 flex items-center justify-center py-8">
        <div className={wide ? "w-full min-w-0 max-w-lg" : "w-full max-w-sm"}>
          {children}
        </div>
      </main>

      <footer className="py-4 text-xs text-muted-foreground">
        <nav className="flex items-center justify-center gap-x-4">
          <button onClick={() => navigate("/")} className="hover:text-foreground transition-colors">서비스 소개</button>
          <button onClick={() => navigate("/policy?tab=terms")} className="hover:text-foreground transition-colors">이용약관</button>
          <button onClick={() => navigate("/policy?tab=privacy")} className="hover:text-foreground transition-colors">개인정보처리방침</button>
          <button onClick={() => navigate("/contact")} className="hover:text-foreground transition-colors">문의</button>
        </nav>
      </footer>
    </div>
  );
}
