import { type ReactNode, useState } from "react";
import {
  ArchivedBadge,
  PinnedMark,
  PrivateBadge,
} from "@/components/shared/state-badges";
import { TaskLabel, taskName } from "@/components/shared/task-label";
import { Dialog } from "@/components/ui/dialog";
import {
  ChevronDownIcon,
  ExternalLinkIcon,
  InfoIcon,
} from "@/components/ui/icons";
import { STAC_BROWSER_URL } from "@/config";
import { ToolTip } from "@/components/ui/tooltip";
import useScreenSize from "@/hooks/use-screen-size";
import { StarredIcon } from "@/components/ui/icons/starred-icon";
import { SHOELACE_SIZES, ToolTipPlacement } from "@/enums";
import {
  getInferenceParams,
  type BaseModelStacItem,
  type InferenceParam,
} from "@/features/try-fair/api/stac";
import {
  ExperimentalModelBadge,
  getFeatureIcon,
} from "@/features/try-fair/components/model-picker/model-picker-badges";
import type { APIBaseModelItem } from "@/features/try-fair/types/data-types";
import {
  getModelOutputType,
  hasLineOutput,
  hasPolygonOutput,
} from "@/features/try-fair/utils/common";
import {
  getLicenseLabel,
  ModelLinks,
} from "@/features/try-fair/components/model-picker/model-links";
import {
  getModelUsage,
  getProducers,
} from "@/features/try-fair/components/model-picker/model-usage";
import { featureDisplayName } from "@/features/try-fair/utils/common";
import {
  accuracyScope,
  datasetLink,
  describeInputs,
  formatDuration,
  formatScaled,
  formatSetting,
  getTrainingSettings,
  hasTrainingArea,
  getModelMetrics,
  LossChart,
  TrainingAreaMap,
  type EvaluationArea,
  TrainingDataset,
} from "@/features/try-fair/components/model-picker/model-card-extras";

export const formatDay = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

/** A setting whose default is empty, such as an optional input URL, says nothing as a default. */
export const listedDefaults = (params: InferenceParam[]) =>
  params.filter(({ spec }) => spec.default !== "");

const humanize = (value: string) =>
  value.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const modelOutputLabel = (item: BaseModelStacItem) =>
  hasLineOutput(item)
    ? "Lines"
    : item.properties.keywords.includes("point") && hasPolygonOutput(item)
      ? "Points and polygons"
      : humanize(String(getModelOutputType(item)));

const Fact = ({
  label,
  value,
  info,
  change,
  className = "",
}: {
  label: string;
  value?: ReactNode;
  info?: string;
  change?: string | null;
  className?: string;
}) =>
  value ? (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-grey">
        {label}
        {info && (
          <ToolTip content={info} pinOnClick>
            <button
              type="button"
              className="ml-1 inline-flex"
              aria-label={`About ${label}`}
            >
              <InfoIcon className="size-3 text-grey" />
            </button>
          </ToolTip>
        )}
      </dt>
      <dd className="break-words text-sm text-dark">
        {value}
        {change && (
          <span className="ml-1 whitespace-nowrap text-[10px] font-medium tabular-nums text-grey">
            <span className="sr-only">, change from the base model: </span>
            {change}
          </span>
        )}
      </dd>
    </div>
  ) : null;

const PretrainedSource = ({ value }: { value?: string | null }) => {
  if (!value) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-grey">Pretrained on</dt>
      <dd className="break-words text-sm text-dark">
        {/^https?:\/\//.test(value) ? (
          <a
            href={value}
            target="_blank"
            rel="noreferrer"
            className="break-all underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
};

/** The model's item page in STAC Browser, which mirrors the catalog's API paths. */
export const stacBrowserItemUrl = (
  browserUrl: string,
  source: "base" | "local",
  itemId: string,
) =>
  `${browserUrl.replace(/\/?$/, "/")}collections/${source}-models/items/${encodeURIComponent(itemId)}`;

/**
 * Everything worth knowing about a model before choosing it: description,
 * specs, keywords and its default prediction settings. "Use this model"
 * selects it the same way clicking its card does.
 */
export const ModelDetailsDialog = ({
  model,
  source,
  isSelected,
  onClose,
  onUseModel,
  onGoToArea,
  onViewSample,
}: {
  /** The model to show; null keeps the dialog closed. */
  model: APIBaseModelItem | null;
  source: "base" | "local";
  isSelected: boolean;
  onClose: () => void;
  /** Left out where the model can't be used, such as on a map request result. */
  onUseModel?: (model: APIBaseModelItem) => void;
  onGoToArea?: (model: APIBaseModelItem, area: EvaluationArea) => void;
  onViewSample?: (model: APIBaseModelItem) => void;
}) => {
  const [trainingOpen, setTrainingOpen] = useState(false);
  const { isMobile } = useScreenSize();
  const properties = model?.stac.properties;
  const dataset = model ? datasetLink(model.stac) : undefined;
  const metrics = model ? getModelMetrics(model.stac) : [];
  const accuracyNote = metrics.some(({ change }) => change)
    ? "The small figure after each score is the change from the base model, scored on the same split."
    : null;
  const category = properties?.["fair:category"] ?? model?.category ?? "";
  const FeatureIcon = getFeatureIcon(category);
  // Some models have no hyperparameters recorded; show no settings then.
  const params = properties?.["mlm:hyperparameters"]
    ? listedDefaults(getInferenceParams(model!.stac))
    : [];
  const splitFact = (
    <Fact
      label="Fine-tuning split"
      value={
        properties?.["fair:split_spec"]?.strategy
          ? humanize(properties["fair:split_spec"].strategy)
          : null
      }
      info={properties?.["fair:split_spec"]?.description}
    />
  );
  const producers = getProducers(properties);
  const producedByPublisher =
    producers.length === 1 && producers[0].name === model?.user?.username;

  return (
    <Dialog
      isOpened={model !== null}
      closeDialog={onClose}
      label="Model details"
      size={SHOELACE_SIZES.MEDIUM}
    >
      {model && properties && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="break-words text-lg font-semibold text-dark">
                  {properties.title || model.name}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {category && (
                    <span className="inline-flex items-center gap-1.5 rounded bg-grey px-2 py-1 text-xs leading-none text-white">
                      <FeatureIcon className="size-3" aria-hidden="true" />
                      {featureDisplayName(category)}
                    </span>
                  )}
                  {model.is_pinned && <PinnedMark title="Pinned" />}
                  {model.visibility === "private" && <PrivateBadge />}
                  {model.status === "archived" && <ArchivedBadge />}
                  <ExperimentalModelBadge category={category} focusable />
                  <span className="flex items-center gap-1 text-xs text-grey">
                    <StarredIcon />({model.star_count})
                  </span>
                  {producers.length > 0 && (
                    <span className="text-xs text-grey">
                      by{" "}
                      {producers.map((producer, index) => (
                        <span key={producer.name}>
                          {index > 0 && ", "}
                          {producer.url ? (
                            <a
                              href={producer.url}
                              target="_blank"
                              rel="noreferrer"
                              title={producer.description ?? producer.name}
                              className="underline"
                            >
                              {producer.name}
                            </a>
                          ) : (
                            producer.name
                          )}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2 pt-1.5 empty:hidden">
                {onViewSample && properties["fair:preview"] && (
                  <button
                    type="button"
                    onClick={() => onViewSample(model)}
                    title={
                      [
                        properties["fair:preview"].place?.name,
                        properties["fair:preview"].place?.country,
                      ]
                        .filter(Boolean)
                        .join(", ") || undefined
                    }
                    className="whitespace-nowrap text-xs font-medium text-primary hover:underline"
                  >
                    View sample
                  </button>
                )}
                {STAC_BROWSER_URL && (
                  <a
                    href={stacBrowserItemUrl(
                      STAC_BROWSER_URL,
                      source,
                      model.stac.id,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-primary hover:underline"
                  >
                    STAC Browser
                    <ExternalLinkIcon aria-hidden className="size-3" />
                  </a>
                )}
              </div>
            </div>
            {(properties["mlm:architecture"] || properties.license) && (
              <dl className="grid grid-cols-2 gap-x-4">
                <Fact
                  label="Architecture"
                  value={properties["mlm:architecture"]}
                />
                <Fact label="License" value={getLicenseLabel(model.stac)} />
              </dl>
            )}
            {source === "local" && properties["fair:base_model_title"] && (
              <p className="text-sm text-dark">
                Fine-tuned from {properties["fair:base_model_title"]}
              </p>
            )}
          </div>

          {properties.description && (
            <p className="text-sm leading-relaxed text-grey">
              {properties.description}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <h4 className="text-xs text-grey">Imagery</h4>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-gray-white p-4">
              <Fact label="Inputs" value={describeInputs(model.stac)} />
              <Fact
                label="Resolution"
                value={
                  properties.gsd != null
                    ? `${properties.gsd} m per pixel`
                    : null
                }
              />
              <Fact
                label="Output"
                value={
                  properties.keywords ? modelOutputLabel(model.stac) : null
                }
              />
            </dl>
          </div>

          {metrics.length > 0 && (
            <div className="flex flex-col gap-2">
              <h4 className="text-xs text-grey">
                Accuracy
                {accuracyNote && (
                  <ToolTip
                    content={accuracyNote}
                    placement={
                      isMobile ? ToolTipPlacement.TOP : ToolTipPlacement.RIGHT
                    }
                    pinOnClick
                  >
                    <button
                      type="button"
                      className="ml-1 inline-flex"
                      aria-label="About accuracy"
                    >
                      <InfoIcon className="size-3 text-grey" />
                    </button>
                  </ToolTip>
                )}
              </h4>
              <dl className="grid grid-cols-3 gap-x-4 gap-y-3 rounded-lg bg-gray-white p-4">
                {metrics.map(({ key, name, value, change, description }) => (
                  <Fact
                    key={key}
                    label={name}
                    value={value}
                    info={description}
                    change={change}
                  />
                ))}
                <Fact
                  label="Measured on"
                  value={accuracyScope(model.stac)}
                  className="col-span-full"
                />
              </dl>
              {!model.stac.assets.splits && (
                <p className="text-xs text-grey">
                  The area these scores were measured on is not published for
                  this model.
                </p>
              )}
            </div>
          )}

          {hasTrainingArea(model.stac) && (
            <TrainingAreaMap
              item={model.stac}
              onGoToArea={onGoToArea && ((area) => onGoToArea(model, area))}
            />
          )}

          {(properties["mlm:total_parameters"] != null ||
            properties["fair:flops"] != null) && (
            <div className="flex flex-col gap-2">
              <h4 className="text-xs text-grey">Size</h4>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-gray-white p-4">
                <Fact
                  label="Parameters"
                  value={formatScaled(properties["mlm:total_parameters"])}
                />
                <Fact
                  label="Compute"
                  value={formatScaled(properties["fair:flops"], "FLOPs")}
                  info="Floating-point operations in the model's first prediction on its sample, batch included"
                />
              </dl>
            </div>
          )}

          {(source === "local" ||
            getTrainingSettings(model.stac).length > 0) && (
            <details
              className="group flex flex-col gap-2"
              onToggle={(event) => setTrainingOpen(event.currentTarget.open)}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between text-xs text-grey [&::-webkit-details-marker]:hidden">
                {source === "base" ? "Fine-tuning defaults" : "Training"}
                <ChevronDownIcon
                  className="size-3 shrink-0 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-2 flex flex-col gap-3 rounded-lg bg-gray-white p-4">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  {dataset ? (
                    <TrainingDataset
                      link={dataset}
                      datasetId={properties["fair:dataset_id"]}
                      load={trainingOpen}
                    />
                  ) : (
                    <Fact
                      label="Dataset"
                      value={properties["fair:dataset_id"]}
                    />
                  )}
                  <Fact
                    label="Labelled chips"
                    value={
                      properties["fair:labeled_chip_count"] != null
                        ? String(properties["fair:labeled_chip_count"])
                        : null
                    }
                  />
                  <Fact
                    label="Trained on"
                    value={formatDay(properties["fair:training_started_at"])}
                  />
                  <Fact
                    label="Training time"
                    value={
                      properties["fair:training_duration_seconds"] != null
                        ? formatDuration(
                            properties["fair:training_duration_seconds"],
                          )
                        : null
                    }
                  />
                  {getTrainingSettings(model.stac).map(
                    ({ key, value, description }) => (
                      <Fact
                        key={key}
                        label={humanize(key)}
                        value={value}
                        info={description}
                      />
                    ),
                  )}
                </dl>
                {model.stac.assets["training-metrics"] && (
                  <LossChart
                    href={model.stac.assets["training-metrics"].href}
                  />
                )}
              </div>
            </details>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-gray-white p-4">
            <Fact label="Model ID" value={model.stac_item_id} />
            <Fact
              label="Type"
              value={source === "base" ? "Base model" : "Local model"}
            />
            <Fact
              label="Published by"
              value={producedByPublisher ? null : model.user?.username}
            />
            <Fact label="Framework" value={properties["mlm:framework"]} />
            {source === "base" && (
              <PretrainedSource value={properties["mlm:pretrained_source"]} />
            )}
            <Fact
              label="Tasks"
              value={
                properties["mlm:tasks"]?.length > 0 && (
                  <span className="flex flex-wrap gap-x-3">
                    {properties["mlm:tasks"].map((task) => (
                      <TaskLabel key={task} task={taskName([task])}>
                        {humanize(task)}
                      </TaskLabel>
                    ))}
                  </span>
                )
              }
            />
            <Fact label="Created" value={formatDay(model.created_at)} />
            <Fact label="Updated" value={formatDay(model.last_modified)} />
            {getModelUsage(model).map(({ label, value }) => (
              <Fact key={label} label={label} value={value} />
            ))}
            {splitFact}
            <ModelLinks item={model.stac} />
          </dl>

          {(properties.keywords?.length ?? 0) > 0 && (
            <div className="flex flex-col gap-2">
              <h4 className="text-xs text-grey">Keywords</h4>
              <ul className="flex flex-wrap gap-2">
                {properties.keywords.map((keyword) => (
                  <li
                    key={keyword}
                    className="rounded-full bg-light-gray px-2.5 py-1 text-xs text-dark"
                  >
                    {keyword}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {params.length > 0 && (
            <div className="flex flex-col gap-2">
              <h4 className="text-xs text-grey">Default prediction settings</h4>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {params.map(({ key, spec }) => (
                  <div key={key} className="flex justify-between gap-2">
                    <dt className="flex min-w-0 items-center text-grey">
                      <span className="truncate">{humanize(key)}</span>
                      {spec.description && (
                        <ToolTip content={spec.description} pinOnClick>
                          <button
                            type="button"
                            className="ml-1 inline-flex shrink-0"
                            aria-label={`About ${humanize(key)}`}
                          >
                            <InfoIcon className="size-3 text-grey" />
                          </button>
                        </ToolTip>
                      )}
                    </dt>
                    <dd className="text-dark">{formatSetting(spec.default)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-off-white px-5 py-2.5 text-sm text-dark hover:bg-[#E5E4E4]"
            >
              Close
            </button>
            {onUseModel && (
              <button
                type="button"
                disabled={isSelected}
                onClick={() => onUseModel(model)}
                className="rounded-lg bg-primary px-5 py-2.5 text-sm text-white hover:bg-[#dd5f60] disabled:cursor-not-allowed disabled:bg-[#E3E5E8]"
              >
                {isSelected ? "In use" : "Use this model"}
              </button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
};
