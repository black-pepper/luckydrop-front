import { useEffect } from "react";
import { Navigate, Outlet, useLocation, useMatch } from "react-router-dom";
import { useRequireAuth } from "@/hooks/useRequireAuth";
import { useCurrentUser, type AuthenticatedAccount } from "@/hooks/useManageProfile";
import { getLoginDestination, getManageDestination, storeLoginDestination } from "@/lib/manageRedirect";
import { supabase } from "@/lib/supabase";
import { ProfileSetupScreen } from "@/pages/manage/ManageProfileSetup";

function useManageLocation() {
  const location = useLocation();
  const isLogin = !!useMatch("/manage/login");
  const isSetup = !!useMatch("/manage/profile-setup");
  const redirectTo = isLogin
    ? getLoginDestination(location.state)
    : getManageDestination(isSetup ? location.state?.redirectTo : location.pathname + location.search + location.hash);
  return { isLogin, isSetup, redirectTo };
}

function AuthenticatedRoutes({ account }: { account: AuthenticatedAccount }) {
  const { isLogin, isSetup, redirectTo } = useManageLocation();
  const { query, saveName, confirmProfile } = useCurrentUser(account);
  const profile = query.data;

  useEffect(() => {
    if (isLogin && profile) storeLoginDestination();
  }, [isLogin, profile]);

  async function logout() {
    account.signal.throwIfAborted();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    storeLoginDestination();
  }

  if (!profile) {
    return (
      <ProfileSetupScreen model={query.isError && !query.isFetching
        ? { status: "error", retry: () => void query.refetch(), logout }
        : { status: "loading" }}
      />
    );
  }

  if (profile.profileCompleted) {
    if (isLogin || isSetup) return <Navigate to={redirectTo ?? "/manage"} replace />;
  } else if (!isSetup) {
    return <Navigate to="/manage/profile-setup" replace state={{ redirectTo }} />;
  }

  return <Outlet context={{ account, profile, saveName, confirmProfile, logout }} />;
}

export default function ProtectedRoute() {
  const account = useRequireAuth();
  const { isLogin, redirectTo } = useManageLocation();

  if (account === undefined) return <ProfileSetupScreen model={{ status: "loading" }} />;
  if (!account) return isLogin
    ? <Outlet />
    : <Navigate to="/manage/login" replace state={{ redirectTo }} />;

  return <AuthenticatedRoutes key={account.version} account={account} />;
}
