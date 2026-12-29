import type { StacProvider } from "@/features/try-fair/api/stac";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";

export const getProducers = (
  properties: { providers?: StacProvider[] } | undefined,
) =>
  properties?.providers?.filter((provider) =>
    provider.roles?.includes("producer"),
  ) ?? [];

export const producerNames = (properties: Parameters<typeof getProducers>[0]) =>
  getProducers(properties)
    .map((producer) => producer.name)
    .join(", ");

export const formatMadeBy = (model: APIBaseModelItem) =>
  producerNames(model.stac.properties) || model.user?.username;

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

type RunCounts = Pick<
  APIBaseModelItem,
  "prediction_runs" | "map_request_count"
>;

export const mapRequestTotal = (model: RunCounts) =>
  (model.prediction_runs ?? 0) + (model.map_request_count ?? 0);

export const formatRuns = (model: RunCounts) =>
  plural(mapRequestTotal(model), "run", "runs");

export const getModelUsage = (
  model: APIBaseModelItem,
): { label: string; value: string }[] => {
  const facts = [
    { label: "Runs", value: mapRequestTotal(model).toLocaleString() },
    { label: "Users", value: (model.user_count ?? 0).toLocaleString() },
    {
      label: "Feedback",
      value: plural(model.feedback_count ?? 0, "entry", "entries"),
    },
  ];
  if (model.local_model_count !== undefined) {
    facts.push({
      label: "Local models",
      value: `${model.local_model_count.toLocaleString()} created`,
    });
  }
  return facts;
};
