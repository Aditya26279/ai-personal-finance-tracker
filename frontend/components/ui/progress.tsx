import * as ProgressPrimitive from "@radix-ui/react-progress";

type Props = {
  value: number;
  label: string;
  status?: string;
};

// Shadcn/ui Progress composition, styled with the FinWise budget palette.
export function Progress({ value, label, status = "healthy" }: Props) {
  const progress = Math.min(100, Math.max(0, value));
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={"progress " + status}
      value={progress}
      aria-label={label}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        style={{ width: progress + "%" }}
      />
    </ProgressPrimitive.Root>
  );
}
