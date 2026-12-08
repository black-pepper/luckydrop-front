import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function ContentInfoField({
  label,
  value,
  muted = false,
  editor,
}: {
  label: ReactNode;
  value: ReactNode;
  muted?: boolean;
  editor?: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="pl-1 text-sm">{label}</Label>
      {editor ?? (
        <p className={cn("rounded-md bg-muted/30 px-3 py-2 text-sm", muted ? "text-muted-foreground" : "text-foreground")}>
          {value}
        </p>
      )}
    </div>
  );
}
