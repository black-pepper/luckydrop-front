import React from "react";
import { useRequireAuth } from "@/hooks/useRequireAuth";

interface Props {
  children: React.ReactNode;
  loadingMessage?: string;
}

const ProtectedRoute: React.FC<Props> = ({ children, loadingMessage = "로딩 중..." }) => {
  const { userId, isLoading, isAuthenticated } = useRequireAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-manage-bg">
        <span role="status" className="text-muted-foreground text-sm">{loadingMessage}</span>
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return <React.Fragment key={userId}>{children}</React.Fragment>;
};

export default ProtectedRoute;
