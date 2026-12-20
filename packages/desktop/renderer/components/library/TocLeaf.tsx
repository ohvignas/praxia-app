export interface TocLeafProps {
  /** Article reference, e.g. "art. 1130". Named articleRef (not ref) to avoid React reserved prop name. */
  articleRef: string;
  label: string;
  active?: boolean | undefined;
  onClick?: () => void;
}

export function TocLeaf({ articleRef, label, active, onClick }: TocLeafProps) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : "false"}
      onClick={onClick}
      className={
        "w-full h-7 pl-[60px] pr-2 flex items-center gap-2 rounded text-[12px] text-left " +
        (active
          ? "bg-muted/50 text-foreground font-medium border-l-2 border-primary -ml-px"
          : "text-muted-foreground hover:bg-muted/60")
      }
    >
      <span className={"font-mono text-[10.5px] shrink-0 " + (active ? "text-foreground" : "text-muted-foreground")}>
        {articleRef}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}
