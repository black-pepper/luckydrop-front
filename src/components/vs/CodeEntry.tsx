import CodeInputCard from "@/components/draw/CodeInputCard";
import { CONTENT_TYPE_LABEL_MAP } from "@/lib/contentTypeConstants";

export default function CodeEntry({ initialCode, error, pending, seconds, title, onEnter, onCodeChange }: {
  initialCode: string;
  error: string;
  pending: boolean;
  seconds: number;
  title: string;
  onEnter: (value: string) => void;
  onCodeChange: (value: string) => void;
}) {
  return (
    <CodeInputCard
      type="VERSUS"
      title={title || CONTENT_TYPE_LABEL_MAP.VERSUS}
      description="주최자가 알려준 초대 코드를 입력해 주세요."
      status={title ? CONTENT_TYPE_LABEL_MAP.VERSUS : undefined}
      initialValue={initialCode}
      error={error}
      loading={pending}
      cooldownRemainingSeconds={seconds}
      onSubmit={onEnter}
      onCodeChange={onCodeChange}
      notice={
        <>
          <p>주최자가 지정한 닉네임을 사용해요. 투표 중에는 참여자와 메인 화면에서 선택지별 닉네임을 볼 수 있어요.</p>
          <p>참여자는 채팅을 볼 수 있어요. 채팅에는 작성 당시 선택한 진영이 표시돼요.</p>
          <p>채팅에 개인정보를 남기지 마세요.</p>
        </>
      }
    />
  );
}
