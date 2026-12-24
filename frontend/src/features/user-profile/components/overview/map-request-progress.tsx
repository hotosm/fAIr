import type { ReactNode } from "react";
import { CheckIcon } from "@/components/ui/icons";
import { ToolTip } from "@/components/ui/tooltip";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import type { TOfflinePrediction } from "@/types";
import { cn } from "@/utils";

const STEPS = [
  "Waiting to start",
  "Downloading imagery",
  "Predicting",
  "Writing results",
];

const STEP_OF_STAGE: Record<
  NonNullable<TOfflinePrediction["stage"]>,
  number
> = {
  queued: 0,
  downloading_imagery: 1,
  predicting: 2,
  writing_results: 3,
};

const ProgressSteps = ({ current }: { current: number }) => (
  <ol className="flex flex-col gap-1.5 py-1 text-left">
    {STEPS.map((step, index) => (
      <li
        key={step}
        aria-current={index === current ? "step" : undefined}
        className={cn(
          "flex items-center gap-2",
          index === current && "font-semibold",
          index > current && "opacity-60",
        )}
      >
        <span aria-hidden="true" className="flex w-3 justify-center">
          {index < current ? <CheckIcon className="h-2.5 w-3" /> : "•"}
        </span>
        {step}
        {index < current && <span className="sr-only">, done</span>}
      </li>
    ))}
  </ol>
);

/** Replaces the given action with "View progress" for an unfinished request in Advanced mode. */
export const MapRequestProgress = ({
  request,
  className,
  children,
}: {
  request: TOfflinePrediction;
  className: string;
  children: ReactNode;
}) => {
  const { mappingMode } = useTryFairParams();
  if (mappingMode !== "advanced" || !request.stage) {
    return children;
  }
  return (
    <ToolTip
      content={<ProgressSteps current={STEP_OF_STAGE[request.stage]} />}
      pinOnClick
    >
      <button type="button" className={className}>
        View progress
      </button>
    </ToolTip>
  );
};
