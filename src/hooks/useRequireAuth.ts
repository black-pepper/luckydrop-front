import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { currentUserKey, type AuthenticatedAccount } from "@/hooks/useManageProfile";

export function useRequireAuth() {
  const queryClient = useQueryClient();
  const [account, setAccount] = useState<AuthenticatedAccount | null>();
  const accountVersion = useRef(0);

  useEffect(() => {
    let active = true;
    let authEventReceived = false;
    let current: { userId: string; controller: AbortController } | undefined;

    function clearAccount() {
      if (!current) return;
      current.controller.abort();
      queryClient.removeQueries({ queryKey: currentUserKey(current.userId), exact: true });
      current = undefined;
    }

    function syncAccount(userId: string | undefined) {
      if (userId === current?.userId && current) return;
      clearAccount();
      if (userId === undefined) {
        setAccount(null);
        return;
      }

      current = { userId, controller: new AbortController() };
      setAccount({ userId, signal: current.controller.signal, version: ++accountVersion.current });
    }

    void supabase.auth.getSession().then(
      ({ data }) => { if (active && !authEventReceived) syncAccount(data.session?.user.id); },
      () => { if (active && !authEventReceived) syncAccount(undefined); },
    );

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      authEventReceived = true;
      syncAccount(session?.user.id);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      clearAccount();
    };
  }, [queryClient]);

  return account;
}
