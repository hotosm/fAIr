import { isAxiosError } from "axios";
import { DefaultOptions, UseMutationOptions } from "@tanstack/react-query";

export const queryConfig = {
  queries: {
    refetchOnWindowFocus: false,
    // One retry for a passing blip; a client error or throttling won't change on retry.
    retry: (failureCount, error) =>
      failureCount < 1 &&
      !(isAxiosError(error) && (error.response?.status ?? 500) < 500),
    staleTime: 1000 * 60,
  },
} satisfies DefaultOptions;

export type ApiFnReturnType<FnType extends (...args: any) => Promise<any>> =
  Awaited<ReturnType<FnType>>;

export type QueryConfig<T extends (...args: any[]) => any> = Omit<
  ReturnType<T>,
  "queryKey" | "queryFn"
>;

export type MutationConfig<
  MutationFnType extends (...args: any) => Promise<any>,
> = UseMutationOptions<
  ApiFnReturnType<MutationFnType>,
  Error,
  Parameters<MutationFnType>[0]
>;

export const QUERY_KEYS = {
  MODEL_DETAILS: (modelId: string) => `model-details-${modelId}`,
  TRAINING_AREAS: (datasetId: number, offset: number) =>
    `training-areas-${datasetId}-${offset}`,
};
