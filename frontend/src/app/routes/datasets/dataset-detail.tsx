import { errorMessages } from "@/constants";
import area from "@turf/area";
import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/providers/auth-provider";
import { AIModelIcon } from "@/components/ui/icons/ai-model-icon";
import {
  useDataset,
  useFileSize,
  useHuggingFaceRepo,
  useModelsTrainedOn,
  useSavedImagery,
  useValidation,
} from "@/features/dataset-catalog/api/catalog";
import { AdminMenu } from "@/features/dataset-catalog/components/admin-menu";
import {
  DetailLayout,
  DetailMessage,
} from "@/features/dataset-catalog/components/detail-layout";
import {
  CiteBox,
  ClassSplit,
  DownloadMenu,
  type Fact,
  FactList,
  HeaderLink,
  HeaderTextLink,
  LimitationsBox,
  LoadBox,
  SectionTitle,
} from "@/features/dataset-catalog/components/detail-parts";
import {
  EntryMap,
  EntryMapSkeleton,
} from "@/features/dataset-catalog/components/entry-map";
import {
  LOADING_LICENSE,
  useEntryImagery,
} from "@/features/dataset-catalog/hooks/use-entry-imagery";
import type { DatasetRow } from "@/features/dataset-catalog/types";
import {
  classShares,
  labelClassRows,
  labelClassStyle,
} from "@/features/dataset-catalog/utils/classes";
import {
  datasetEntry,
  datasetFileUrl,
  formatDay,
  stacItemUrl,
} from "@/features/dataset-catalog/utils/entries";
import {
  citation,
  datasetFiles,
  formatArea,
  formatFileSize,
  LOADING,
  trainingFacts,
  validationAnswer,
} from "@/features/dataset-catalog/utils/files-and-facts";
import {
  datasetLicense,
  isUnlicensed,
  licenseCredit,
  OSM_LICENSE,
} from "@/features/dataset-catalog/utils/licenses";
import {
  datasetSnippet,
  huggingFaceSnippet,
} from "@/features/dataset-catalog/utils/snippets";
import { useTryFairParams } from "@/features/try-fair/hooks/use-try-fair-params";
import { useResultFeatures } from "@/features/user-profile/components/map-requests/map-request-result-map";

const TrainedModels = ({ datasetId }: { datasetId: number }) => {
  const { data: models } = useModelsTrainedOn(datasetId, true);
  if (!models) return null;
  return (
    <section aria-labelledby="models-title">
      <SectionTitle id="models-title">
        Models trained on this dataset
      </SectionTitle>
      <div className="rounded-lg border border-gray-border bg-gray-white px-5 text-sm">
        {models.length === 0 && (
          <p className="flex items-center gap-3 py-5 text-grey">
            <AIModelIcon aria-hidden className="size-[22px]" />
            None yet
          </p>
        )}
        <ul className="divide-y divide-gray-border">
          {models.map(({ id, name, created_at, user }) => (
            <li key={id} className="flex flex-wrap justify-between gap-2 py-4">
              <span className="font-medium">{name}</span>
              <span className="text-grey">
                {user.username} · {formatDay(created_at)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

const labelFacts = (
  dataset: DatasetRow,
  madeBy: string,
  advanced: boolean,
): Fact[] => {
  const { properties } = dataset.stac;
  const { username } = dataset.user;
  const attributes = properties["label:properties"] ?? [];
  return [
    ...(attributes.length
      ? [{ label: "Attributes", value: attributes.join(", ") }]
      : []),
    { label: "Version", value: properties.version },
    ...(username === madeBy
      ? []
      : [{ label: "Registered by", value: username }]),
    ...(advanced
      ? [
          {
            label: "STAC ID",
            value: dataset.stac_id,
            mono: true,
            copy: { text: dataset.stac_id, what: "STAC ID" },
          },
        ]
      : []),
  ];
};

const datasetLimits = (dataset: DatasetRow): string[] => {
  const outside = dataset.stac.properties["fair:labels_outside_imagery"] ?? 0;
  return outside > 0
    ? [
        `${outside.toLocaleString()} ${outside === 1 ? "label lies outside the imagery and was" : "labels lie outside the imagery and were"} left out.`,
      ]
    : [];
};

export const DatasetDetailPage = () => {
  const { id } = useParams();
  const { data: dataset, isError } = useDataset(id);

  if (isError)
    return (
      <DetailMessage kind="training">
        This dataset could not be loaded.
      </DetailMessage>
    );
  if (!dataset) return <DetailMessage kind="training" />;
  return <DatasetDetail dataset={dataset} />;
};

const DatasetDetail = ({ dataset }: { dataset: DatasetRow }) => {
  const { isAuthenticated, user } = useAuth();
  const { mappingMode } = useTryFairParams();
  const entry = datasetEntry(dataset);
  const { properties, assets } = dataset.stac;
  const { data: labels = null, isLoading } = useResultFeatures(
    entry.geojsonUrl,
    errorMessages.MAP_LOAD_FAILURE,
  );
  const { data: validation } = useValidation("training", dataset.stac_id);
  const imagery = useEntryImagery(entry);
  const saved = useSavedImagery(entry);
  const download = useFileSize(assets.download?.href);
  const repo = useHuggingFaceRepo(entry.huggingFaceUrl);
  const classStyle = useMemo(
    () =>
      labels && labelClassStyle(properties["label:classes"], labels.features),
    [labels, properties],
  );
  const shares = labels ? classShares(classStyle, labels.features) : [];

  const limits = datasetLimits(dataset);
  const advanced = isAuthenticated && mappingMode === "advanced";
  return (
    <DetailLayout
      entry={entry}
      advanced={advanced}
      actions={
        <>
          {repo?.isPublic && (
            <HeaderLink href={repo.url}>Open on Hugging Face</HeaderLink>
          )}
          {isAuthenticated && user.is_staff && (
            <AdminMenu
              entry={entry}
              needsImageryLicense={
                !imagery.isLoading && isUnlicensed(imagery.licenses)
              }
              isLoadingLicense={imagery.isLoading}
            />
          )}
          <DownloadMenu files={datasetFiles(dataset, advanced)} />
        </>
      }
      links={
        !entry.isPrivate && (
          <HeaderTextLink href={datasetFileUrl(dataset.id, "layers.qlr")}>
            QGIS file
          </HeaderTextLink>
        )
      }
      factRows={[
        trainingFacts(dataset, entry),
        [
          {
            label: "Coverage",
            value: formatArea(area(dataset.stac.geometry) / 1e6),
          },
          imagery.isLoading
            ? LOADING_LICENSE
            : {
                label: "License",
                ...datasetLicense(properties.license, imagery.licenses),
              },
          {
            label: "Validation",
            ...(validation === undefined
              ? LOADING
              : validationAnswer(validation)),
          },
          ...(download.isLoading
            ? [{ label: "ZIP download", ...LOADING }]
            : download.data
              ? [
                  {
                    label: "ZIP download",
                    value: formatFileSize(download.data),
                  },
                ]
              : []),
        ],
      ]}
      map={
        saved.isLoading ? (
          <EntryMapSkeleton />
        ) : (
          <EntryMap
            key={`${entry.id}-${entry.isPrivate}`}
            entry={{ ...entry, ...saved.data }}
            features={labels}
            isLoading={isLoading}
            classStyle={classStyle}
            shares={shares}
            swipeLabels={imagery.swipeLabels}
          />
        )
      }
      side={
        <>
          <ClassSplit
            shares={shares}
            loadingRows={
              isLoading ? labelClassRows(properties["label:classes"]) : 0
            }
          />
          <FactList title="Imagery" facts={imagery.facts} />
          <FactList
            title="Labels"
            facts={labelFacts(dataset, entry.madeBy, advanced)}
          />
          {limits.length > 0 && <LimitationsBox limits={limits} />}
          <CiteBox
            citation={citation(entry, properties.version)}
            credits={[
              properties.license === OSM_LICENSE
                ? "Labels: © OpenStreetMap contributors, ODbL 1.0"
                : licenseCredit(
                    "Labels",
                    properties.license,
                    properties.providers,
                  ),
              ...imagery.credits,
            ]}
            isLoading={imagery.isLoading}
          />
        </>
      }
      boxes={[
        advanced && !entry.isPrivate && (
          <LoadBox
            key="load"
            code={
              repo?.isPublic
                ? huggingFaceSnippet(repo.id)
                : datasetSnippet(stacItemUrl(entry), assets)
            }
          />
        ),
      ]}
      below={advanced && <TrainedModels datasetId={dataset.id} />}
    />
  );
};
