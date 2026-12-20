import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext } from "react-router-dom";
import { getCurrentUser, isUserInfo, updateCurrentUser } from "@/api/client";
import type { UserInfo } from "@/api/types";

export type AuthenticatedAccount = { userId: string; signal: AbortSignal; version: number };
export const currentUserKey = (userId: string) => ["current-user", userId] as const;

export function useCurrentUser(account: AuthenticatedAccount) {
  const queryClient = useQueryClient();
  const queryKey = currentUserKey(account.userId);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => getCurrentUser({ userId: account.userId, signal }),
    staleTime: Infinity,
    retry: false,
  });

  async function saveName(name: string) {
    const saved = await updateCurrentUser({ name }, account);
    account.signal.throwIfAborted();
    return saved;
  }

  async function confirmProfile(saved?: UserInfo) {
    account.signal.throwIfAborted();
    const confirmed = isUserInfo(saved) && saved.profileCompleted ? saved : await getCurrentUser(account);
    if (!confirmed.profileCompleted) return null;

    // A GET started before the save must not replace the confirmed profile.
    await queryClient.cancelQueries({ queryKey, exact: true });
    account.signal.throwIfAborted();
    queryClient.setQueryData(queryKey, confirmed);
    return confirmed;
  }

  return { query, saveName, confirmProfile };
}

type ManageProfile = Pick<ReturnType<typeof useCurrentUser>, "saveName" | "confirmProfile"> & {
  account: AuthenticatedAccount;
  profile: UserInfo;
  logout: () => Promise<void>;
};

export function useManageProfile() {
  return useOutletContext<ManageProfile>();
}
