import { KeyRound } from "lucide-react";
import CodeInputCard from "@/components/draw/CodeInputCard";
import { CONTENT_TYPE_LABEL_MAP } from "@/lib/contentTypeConstants";

export default function CodeEntry({ initialCode, error, pending, seconds, title, onEnter }: {
  initialCode: string;
  error: string;
  pending: boolean;
  seconds: number;
  title: string;
  onEnter: (value: string) => void;
}) {
  return (
    <CodeInputCard
      title={title || CONTENT_TYPE_LABEL_MAP.VERSUS}
      description="주최자가 알려준 초대 코드를 입력해 주세요."
      status={title ? CONTENT_TYPE_LABEL_MAP.VERSUS : undefined}
      initialValue={initialCode}
      error={error}
      loading={pending}
      cooldownRemainingSeconds={seconds}
      onSubmit={onEnter}
      customEntry={{
        icon: KeyRound,
        label: "초대 코드",
        maxLength: 100,
        notice: (
          <>
            <p>주최자가 지정한 닉네임을 사용해요. 닉네임과 선택 진영은 진행 중 메인 화면에 공개돼요.</p>
            <p>채팅은 작성 당시 선택한 진영에 공개돼요. 확정된 결과와 채팅은 종료 후 2년간 보관돼요.</p>
            <p>채팅에 개인정보를 남기지 마세요.</p>
          </>
        ),
      }}
    />
  );
}
