import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { ManagementAction } from "@/components/manage/ManagementListItem";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function DeleteMessage({ onConfirm, icon = false }: { onConfirm: () => void; icon?: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {icon ? <ManagementAction label="메시지 삭제"><Trash2 className="h-4 w-4 text-destructive" /></ManagementAction> : <Button variant="outline">메시지 삭제</Button>}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>메시지를 삭제할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            삭제하면 이 우체통에서 본문을 다시 볼 수 없어요.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>삭제하기</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
