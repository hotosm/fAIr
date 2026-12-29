import area from "@turf/area";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { taskName } from "@/components/shared/task-label";
import { ToolTip } from "@/components/ui/tooltip";
import { useAuth } from "@/app/providers/auth-provider";
import { APPLICATION_ROUTES } from "@/constants/routes";
import {
  usePublishedItem,
  usePublishedPrediction,
  useValidation,
} from "@/features/dataset-catalog/api/catalog";
import { AdminMenu } from "@/features/dataset-catalog/components/admin-menu";
import {
  DetailLayout,
  DetailMessage,
} from "@/features/dataset-catalog/components/detail-layout";
import {
  Box,
  CiteBox,
  ClassSplit,
  DownloadMenu,
  FactList,
  HEADER_LINK,
  HeaderTextLink,
  LimitationsBox,
  LoadBox,
} from "@/features/dataset-catalog/components/detail-parts";
import { EntryMap } from "@/features/dataset-catalog/components/entry-map";
import {
  PublishDialog,
  PublishIcon,
} from "@/features/dataset-catalog/components/publish-box";
import {
  LOADING_LICENSE,
  useEntryImagery,
} from "@/features/dataset-catalog/hooks/use-entry-imagery";
import type { PredictionRow } from "@/features/dataset-catalog/types";
import { classShares } from "@/features/dataset-catalog/utils/classes";
import {
  hasOsmShapes,
  predictionEntry,
  predictionFileUrl,
  shapeName,
  stacItemUrl,
} from "@/features/dataset-catalog/utils/entries";
import {
  citation,
  formatArea,
  LOADING,
  modelAccuracy,
  predictionFiles,
  settingFacts,
  validationAnswer,
} from "@/features/dataset-catalog/utils/files-and-facts";
import {
  licenseCredit,
  modelCredit,
  predictionLicense,
} from "@/features/dataset-catalog/utils/licenses";
import { predictionSnippet } from "@/features/dataset-catalog/utils/snippets";
import type { BaseModelStacItem } from "@/features/try-fair/api/stac";
import { useStacModelItem } from "@/features/try-fair/hooks/use-base-models";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import {
  getPredictionClassStyle,
  type PredictionClassStyle,
} from "@/features/try-fair/utils/prediction-classes";
import { useResultFeatures } from "@/features/user-profile/components/map-requests/map-request-result-map";
import {
  largeResultTilesUrl,
  useResultTileFields,
} from "@/features/user-profile/components/map-requests/result-tiles";
import { cn } from "@/utils";

export const PredictionDatasetPage = () => {
  const { id } = useParams();
  const { data: prediction, isError } = usePublishedPrediction(id);

  if (isError)
    return (
      <DetailMessage kind="predictions">
        This prediction could not be loaded.
      </DetailMessage>
    );
  if (!prediction) return <DetailMessage kind="predictions" />;
  return <PredictionDetail prediction={prediction} />;
};

const attributeMeaning = (
  name: string,
  style: PredictionClassStyle,
  model?: BaseModelStacItem,
): string =>
  name === style.property && style.classes.length
    ? style.classes
        .filter(({ nodata }) => !nodata)
        .map(({ value, label }) => `${value} ${label.replace(/_/g, " ")}`)
        .join(", ")
    : (model?.properties["cube:variables"]?.[name]?.description ?? "");

const Attributes = ({
  style,
  model,
}: {
  style: PredictionClassStyle;
  model?: BaseModelStacItem;
}) => (
  <Box title="Attributes">
    <dl className="flex flex-col gap-2">
      {style.variables.map(({ name }) => (
        <div key={name}>
          <dt className="font-mono text-[13px]">{name}</dt>
          <dd className="text-[13px] leading-snug text-grey">
            {attributeMeaning(name, style, model)}
          </dd>
        </div>
      ))}
    </dl>
  </Box>
);

const PredictionDetail = ({ prediction }: { prediction: PredictionRow }) => {
  const { isAuthenticated, user } = useAuth();
  const { mappingMode } = useTryFairParams();
  const { data: model, isLoading: modelLoading } = useStacModelItem(
    prediction.local_model_stac_id,
  );
  const isPublic = prediction.visibility === "public";
  const { data: item, isLoading: itemLoading } = usePublishedItem(
    prediction.stac_id,
    isPublic,
  );
  const { data: validation } = useValidation(
    "predictions",
    String(prediction.id),
  );
  const entry = {
    ...predictionEntry(prediction),
    description: isPublic ? item?.description : undefined,
    links: isPublic ? item?.links : undefined,
    shape: shapeName(model?.properties.keywords),
    task: taskName(model?.properties["mlm:tasks"]),
  };
  const imagery = useEntryImagery(entry);
  const tilesUrl = largeResultTilesUrl(prediction);
  const { data: result = null, isLoading } = useResultFeatures(
    tilesUrl ? undefined : entry.geojsonUrl,
  );
  const { data: tileFields, isLoading: tileFieldsLoading } =
    useResultTileFields(tilesUrl);
  const classStyle = useMemo(() => getPredictionClassStyle(model), [model]);
  const shares = result ? classShares(classStyle, result.features) : [];

  const advanced = isAuthenticated && mappingMode === "advanced";
  const isStaff = isAuthenticated && user.is_staff;
  const canManage =
    isStaff || (isAuthenticated && user.osm_id === prediction.user.osm_id);
  const canPublish = prediction.results_ready && canManage && advanced;
  const [isPublishOpen, setPublishOpen] = useState(false);
  const isFromOsm = tilesUrl
    ? !!tileFields?.includes("osm_id")
    : hasOsmShapes(result);
  const areaKm2 = prediction.geometry ? area(prediction.geometry) / 1e6 : null;
  const count = prediction.feature_count;
  const {
    title,
    version,
    "fair:base_model_title": baseModel,
  } = model?.properties ?? {};
  const limits = [
    "Some features may be wrong or missing.",
    ...(isFromOsm ? ["Covers only shapes mapped in OpenStreetMap."] : []),
  ];

  return (
    <DetailLayout
      entry={entry}
      advanced={advanced}
      actions={
        <>
          {canManage && (
            <Link
              to={APPLICATION_ROUTES.MAP_REQUEST_RESULT.replace(
                ":id",
                String(prediction.id),
              )}
              className={cn(HEADER_LINK, "w-full sm:w-auto")}
            >
              View map request
            </Link>
          )}
          {canPublish && (
            <ToolTip content={isPublic ? "Published" : "Publish to Datasets"}>
              <button
                type="button"
                aria-label={isPublic ? "Published" : "Publish"}
                onClick={() => setPublishOpen(true)}
                className={cn(HEADER_LINK, "w-full sm:w-11 sm:px-0")}
              >
                <PublishIcon published={isPublic} />
                <span className="sm:hidden">
                  {isPublic ? "Published" : "Publish"}
                </span>
              </button>
            </ToolTip>
          )}
          {canPublish && (
            <PublishDialog
              isOpened={isPublishOpen}
              onClose={() => setPublishOpen(false)}
              prediction={prediction}
            />
          )}
          {isPublic && isStaff && <AdminMenu entry={entry} />}
          <DownloadMenu files={predictionFiles(prediction, advanced)} />
        </>
      }
      links={
        isPublic && (
          <HeaderTextLink href={predictionFileUrl(prediction.id, "layers.qlr")}>
            QGIS file
          </HeaderTextLink>
        )
      }
      factRows={[
        [
          !isPublic
            ? {
                label: "License",
                value: "Not set",
              }
            : imagery.isLoading || itemLoading || modelLoading
              ? LOADING_LICENSE
              : {
                  label: "License",
                  ...predictionLicense(item, imagery.licenses, model),
                },
          {
            label: "Validation",
            ...(validation === undefined
              ? LOADING
              : validationAnswer(validation)),
          },
          {
            label: "Model accuracy",
            ...(modelLoading ? LOADING : modelAccuracy(model)),
          },
          {
            label: "Features",
            value:
              [count?.toLocaleString(), areaKm2 !== null && formatArea(areaKm2)]
                .filter(Boolean)
                .join(" in ") || "Not recorded",
          },
        ],
      ]}
      map={
        <EntryMap
          key={`${entry.id}-${entry.isPrivate}`}
          entry={entry}
          features={result}
          tilesUrl={tilesUrl}
          isLoading={isLoading}
          classStyle={classStyle}
          shares={shares}
          swipeLabels={imagery.swipeLabels}
        />
      }
      side={
        <>
          <ClassSplit
            shares={shares}
            loadingRows={
              isLoading && classStyle?.colored
                ? classStyle.classes.filter(({ nodata }) => !nodata).length
                : 0
            }
          />
          <FactList title="Imagery" facts={imagery.facts} />
          <FactList
            title="Model"
            facts={[
              {
                label: "Name",
                value: `${title ?? entry.modelTitle}${version ? `, version ${version}` : ""}`,
              },
              ...(baseModel
                ? [{ label: "Fine-tuned from", value: baseModel }]
                : []),
              { label: "Imagery zoom", value: String(prediction.zoom) },
              ...(advanced ? settingFacts(prediction.params ?? {}) : []),
            ]}
          />
          <LimitationsBox limits={limits} />
          <CiteBox
            citation={citation(entry)}
            credits={[
              ...(isPublic && item
                ? [licenseCredit("Result", item.license)]
                : []),
              ...(isFromOsm
                ? ["Shapes: © OpenStreetMap contributors, ODbL 1.0"]
                : []),
              ...imagery.credits,
              ...(model ? [modelCredit(model)] : []),
            ]}
            isLoading={
              imagery.isLoading ||
              itemLoading ||
              modelLoading ||
              isLoading ||
              tileFieldsLoading
            }
          />
        </>
      }
      boxes={[
        classStyle && (
          <Attributes key="attributes" style={classStyle} model={model} />
        ),
        advanced && isPublic && (
          <LoadBox key="load" code={predictionSnippet(stacItemUrl(entry))} />
        ),
      ]}
    />
  );
};
