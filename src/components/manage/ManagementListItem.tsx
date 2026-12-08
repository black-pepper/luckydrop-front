import { forwardRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function ManagementListItem({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return <article className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-3"><div className="min-w-0 flex-1">{children}</div>{actions !== undefined && <div className="flex shrink-0 items-center gap-1">{actions}</div>}</article>;
}

export const ManagementAction = forwardRef<HTMLButtonElement, ComponentProps<typeof Button> & { label: string }>(function ManagementAction({ label, children, onFocus, ...props }, ref) {
  const [open, setOpen] = useState(false);
  return <Tooltip open={open} onOpenChange={setOpen}><TooltipTrigger asChild><Button ref={ref} onFocus={(event) => {
    const button = event.currentTarget;
    if (button.matches(":focus-visible")) window.setTimeout(() => {
      if (document.activeElement === button && button.matches(":focus-visible")) setOpen(true);
    }, 100);
    onFocus?.(event);
  }} type="button" size="icon" variant="ghost" className="h-11 w-11 text-muted-foreground hover:text-foreground" aria-label={label} {...props}>{children}</Button></TooltipTrigger><TooltipContent className="!animate-none">{label}</TooltipContent></Tooltip>;
});

export function ManagementStatus({ children, drawn = false }: { children: ReactNode; drawn?: boolean }) {
  return <Badge variant="outline" className={drawn ? "rounded-full px-2 py-0.5 text-xs font-medium text-muted-foreground" : "rounded-full border-manage-accent/30 bg-manage-accent/10 px-2 py-0.5 text-xs font-medium text-manage-accent"}>{children}</Badge>;
}
