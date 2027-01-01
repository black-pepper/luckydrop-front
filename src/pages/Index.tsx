import { Navigate, useLocation, useParams, useSearchParams, useNavigate } from "react-router-dom";
import CodeInputCard from "@/components/draw/CodeInputCard";
import UserInfoCard from "@/components/draw/UserInfoCard";
import DrawBox from "@/components/draw/DrawBox";
import ResultCard from "@/components/draw/ResultCard";
import RewardListCard from "@/components/draw/RewardListCard";
import ResultHistoryList from "@/components/draw/ResultHistoryList";
import ContentStateCard from "@/components/draw/ContentStateCard";
import ParticipantLayout from "@/components/participant/ParticipantLayout";
import { useIndex } from "@/hooks/useIndex";
import { MessageParticipant } from "@/components/message/MessageParticipant";
import { versusPath } from "@/lib/versus";

const ContentDraw = ({ contentCode }: { contentCode: string }) => {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const initialCode = searchParams.get("code") ?? "";
  const {
    state,
    contentLoadState,
    contentLoadError,
    error,
    loading,
    invitationCode,
    userName,
    remaining,
    drawStatus,
    canDraw,
    isExpired,
    content,
    drawResult,
    history,
    historyLoading,
    historyError,
    historyOnly,
    cooldownRemainingSeconds,
    handleRateLimitError,
    handleCodeSubmit,
    handleStartDraw,
    handleDrawComplete,
    handleDrawAgain,
    handleReset,
    handleViewHistory,
    handleHistoryBack,
  } = useIndex(contentCode);

  if (contentLoadState === "ready" && content?.type === "VERSUS") {
    const invite = new URLSearchParams(hash.slice(1));
    if (!invite.has("code") && initialCode) invite.set("code", initialCode);
    const fragment = invite.toString();
    return <Navigate replace to={versusPath(contentCode) + (fragment ? `#${fragment}` : "")} state={{ versusTitle: content.title }} />;
  }

  if (contentLoadState === "ready" && content?.type !== "DRAW") {
    return content?.type === "MESSAGE"
      ? <MessageParticipant content={content} />
      : <ContentStateCard type="error" onHome={() => navigate("/")} />;
  }

  return (
    <>
          {contentLoadState !== "ready" && (
            <ContentStateCard
              type={contentLoadState}
              message={contentLoadError}
              onHome={() => navigate("/")}
            />
          )}
          {contentLoadState === "ready" && state === "code" && (
            <CodeInputCard
              type="DRAW"
              onSubmit={handleCodeSubmit}
              error={error}
              loading={loading}
              title={content?.title}
              description={content?.description}
              startAt={content?.startAt}
              endAt={content?.endAt}
              initialValue={initialCode}
              cooldownRemainingSeconds={cooldownRemainingSeconds}
            />
          )}
          {contentLoadState === "ready" && state === "user" && (
            <UserInfoCard
              contentCode={contentCode}
              invitationCode={invitationCode}
              userName={userName}
              remainingDraws={remaining}
              hasHistory={true}
              isExpired={isExpired}
              drawStatus={drawStatus}
              canDraw={canDraw}
              cooldownRemainingSeconds={cooldownRemainingSeconds}
              onRateLimit={handleRateLimitError}
              onDraw={handleStartDraw}
              onBack={handleReset}
              onViewHistory={handleViewHistory}
            />
          )}
          {contentLoadState === "ready" && state === "drawing" && (
            <DrawBox onComplete={handleDrawComplete} />
          )}
          {contentLoadState === "ready" && state === "result" && drawResult && (
            <ResultCard
              rewardName={drawResult.rewardName ?? "알 수 없는 보상"}
              rewardImageUrl={drawResult.rewardImageUrl}
              drawNo={drawResult.drawNo ?? 0}
              remainingDraws={remaining}
              cooldownRemainingSeconds={cooldownRemainingSeconds}
              onDrawAgain={handleDrawAgain}
              onFinish={handleReset}
              onViewHistory={handleViewHistory}
              onReset={handleReset}
            />
          )}
          {contentLoadState === "ready" && state === "history" && (
            <ResultHistoryList
              results={history}
              loading={historyLoading}
              error={historyError}
              historyOnly={historyOnly}
              rewards={historyOnly && (
                <RewardListCard contentCode={contentCode} invitationCode={invitationCode}
                  cooldownRemainingSeconds={cooldownRemainingSeconds} onRateLimit={handleRateLimitError} />
              )}
              onBack={handleHistoryBack}
              onReset={handleReset}
            />
          )}
    </>
  );
};

const Index = () => {
  const { contentCode = "" } = useParams();
  return (
    <ParticipantLayout>
      <ContentDraw key={contentCode} contentCode={contentCode} />
    </ParticipantLayout>
  );
};

export default Index;
