import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "@/lib/supabase";

type AuthState = "loading" | "authenticated" | "unauthenticated";

export function useRequireAuth() {
  const navigate = useNavigate();
  const location = useLocation();
  const [userId, setUserId] = useState<string | null>(null);
  const [authState, setAuthState] = useState<AuthState>("loading");

  useEffect(() => {
    let isMounted = true;
    let authEventReceived = false;

    supabase.auth.getSession().then(({ data }) => {
      if (!isMounted || authEventReceived) return;
      setUserId(data.session?.user.id ?? null);
      if (data.session) {
        setAuthState("authenticated");
      } else {
        setAuthState("unauthenticated");
        navigate("/manage/login", { replace: true, state: { redirectTo: location.pathname } });
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === "SIGNED_OUT") {
        authEventReceived = true;
        setUserId(null);
        setAuthState("unauthenticated");
        navigate("/manage/login", { replace: true, state: { redirectTo: location.pathname } });
      }
      if (session) {
        authEventReceived = true;
        setUserId(session.user.id);
        setAuthState("authenticated");
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [navigate, location.pathname]);

  return {
    userId,
    isLoading: authState === "loading",
    isAuthenticated: authState === "authenticated",
  };
}
