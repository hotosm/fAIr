import { type ReactNode, useRef } from "react";
import { createSearchParams, Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";
import { DropDown } from "@/components/ui/dropdown";
import {
  ArrowBackIcon,
  ChevronDownIcon,
  StarIcon,
} from "@/components/ui/icons";
import { PinnedMark, PrivateBadge } from "@/components/shared/state-badges";
import { SkeletonWrapper } from "@/components/ui/skeleton";
import { ExternalLinkIcon } from "@/components/ui/icons/external-link-icon";
import { useToggleStar } from "@/features/dataset-catalog/api/catalog";
import {
  HuggingFaceBadge,
  ShapeTag,
} from "@/features/dataset-catalog/components/catalog-badges";
import type { ClassShare } from "@/features/dataset-catalog/utils/classes";
import type {
  Answer,
  LicenseSource,
} from "@/features/dataset-catalog/utils/licenses";
import { DropdownPlacement, ToolTipPlacement } from "@/enums";
import { useDropdownMenu } from "@/hooks/use-dropdown-menu";
import type { CatalogEntry } from "@/features/dataset-catalog/types";
import { formatDay, listPath } from "@/features/dataset-catalog/utils/entries";
import { InfoTip } from "@/features/try-fair/components/info-tip";
import { FeatureBadge } from "@/features/try-fair/components/model-picker/model-picker-badges";
import { cn, downloadFileAs } from "@/utils";

export const SectionTitle = ({
  children,
  id,
}: {
  children: ReactNode;
  id?: string;
}) => (
  <h2 id={id} className="mb-3 text-xl font-semibold text-dark">
    {children}
  </h2>
);

const StarButton = ({ entry }: { entry: CatalogEntry }) => {
  const toggle = useToggleStar(entry);
  const stars = `${entry.starCount} star${entry.starCount === 1 ? "" : "s"}`;
  return (
    <button
      type="button"
      aria-pressed={entry.isStarred}
      aria-label={`${entry.isStarred ? "Remove your star" : "Add star"}, ${stars}`}
      disabled={toggle.isPending}
      onClick={() => toggle.mutate()}
      className={cn(
        "relative ml-1 inline-flex h-7 items-center gap-1.5 border px-2 text-xs after:absolute after:-inset-2 disabled:cursor-not-allowed",
        entry.isStarred
          ? "border-primary text-primary"
          : "border-gray-border text-grey",
      )}
    >
      <StarIcon aria-hidden className="size-3.5" />
      {entry.starCount}
    </button>
  );
};

export const DetailHeader = ({
  entry,
  advanced,
  action,
  links,
}: {
  entry: CatalogEntry;
  advanced: boolean;
  action?: ReactNode;
  links?: ReactNode;
}) => (
  <>
    <Link
      to={listPath(entry.kind)}
      className="mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-dark hover:text-primary md:mt-6"
    >
      <ArrowBackIcon aria-hidden className="size-[22px]" />
      {entry.kind === "training" ? "Datasets" : "Predictions"}
    </Link>
    <div className="mt-1 flex flex-col gap-4 md:mt-2 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
      <div className="flex min-w-0 flex-col gap-3">
        <h1 className="text-balance break-words text-[26px] font-semibold leading-tight text-dark md:text-4xl">
          <span className="font-normal text-grey">#{entry.id}</span>{" "}
          {entry.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          {entry.category && <FeatureBadge label={entry.category} />}
          <ShapeTag shape={entry.shape} task={entry.task} />
          {entry.beforeImageryUrl && (
            <span className="text-xs font-medium leading-none">
              Before and after imagery
            </span>
          )}
          {entry.isPinned && <PinnedMark title="Pinned" />}
          {entry.isPrivate && <PrivateBadge />}
          <HuggingFaceBadge url={entry.huggingFaceUrl} />
          <span className="flex w-full items-center text-sm text-grey md:w-auto">
            <span>
              {entry.madeBy}{" "}
              <span className="whitespace-nowrap">
                · {formatDay(entry.createdAt)}
              </span>
            </span>
            {advanced && !entry.isPrivate && (
              <span className="ml-1.5">
                <StarButton entry={entry} />
              </span>
            )}
          </span>
          {entry.hashtags.map((tag) => (
            <Link
              key={tag}
              to={{
                pathname: listPath(entry.kind),
                search: createSearchParams({ search: tag }).toString(),
              }}
              className="relative rounded-full border border-gray-border px-2.5 py-0.5 text-xs text-dark after:absolute after:-inset-y-2.5 after:inset-x-0 hover:border-grey"
            >
              {tag}
            </Link>
          ))}
        </div>
        {entry.description && (
          <p className="max-w-[720px] break-words text-sm text-dark md:text-base">
            {entry.description}
          </p>
        )}
      </div>
      {(action || links) && (
        <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
          {action && <div className="flex flex-wrap gap-2">{action}</div>}
          {links && <div className="flex flex-wrap gap-x-4">{links}</div>}
        </div>
      )}
    </div>
  </>
);

export type DownloadFile = {
  title: string;
  href: string;
  /** Browsers show GeoJSON instead of saving it, so it is saved under this name. */
  saveAs?: string;
};

const HEADER_BUTTON =
  "flex min-h-11 items-center justify-center gap-2 border px-4 text-sm font-medium";

export const HEADER_LINK = cn(
  HEADER_BUTTON,
  "border-dark text-dark hover:bg-off-white",
);

export const HeaderLink = ({
  href,
  download = false,
  children,
}: {
  href: string;
  download?: boolean;
  children: ReactNode;
}) => (
  <a
    href={href}
    {...(download
      ? { download: true }
      : { target: "_blank", rel: "noreferrer" })}
    className={HEADER_LINK}
  >
    {children}
    {!download && <ExternalLinkIcon aria-hidden className="size-3.5" />}
  </a>
);

export const HeaderTextLink = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) => (
  <a
    href={href}
    download
    className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
  >
    {children}
    <ChevronDownIcon aria-hidden className="size-3 -rotate-90" />
  </a>
);

export const HeaderMenu = ({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: (close: () => void) => ReactNode;
}) => {
  const { onDropdownHide, dropdownRef } = useDropdownMenu();
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <DropDown
      ref={dropdownRef}
      placement={DropdownPlacement.BOTTOM_END}
      distance={4}
      disableCheveronIcon
      triggerComponent={
        <button
          ref={triggerRef}
          type="button"
          className={cn(HEADER_BUTTON, className)}
        >
          {label}
          <ChevronDownIcon aria-hidden className="size-3" />
        </button>
      }
    >
      <div
        onKeyDownCapture={({ key }) => {
          if (key === "Escape") triggerRef.current?.focus();
        }}
        className="w-64 rounded-lg border border-gray-border bg-white p-1"
      >
        {children(onDropdownHide)}
      </div>
    </DropDown>
  );
};

export const DownloadMenu = ({ files }: { files: DownloadFile[] }) => (
  <HeaderMenu label="Download" className="border-primary bg-primary text-white">
    {(close) => (
      <ul className="max-h-[60vh] overflow-y-auto">
        {files.map(({ title, href, saveAs }) => (
          <li key={title}>
            <a
              href={href}
              onClick={(event) => {
                close();
                if (!saveAs) return;
                event.preventDefault();
                void downloadFileAs(href, saveAs);
              }}
              className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-dark hover:bg-off-white focus-visible:-outline-offset-2"
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    )}
  </HeaderMenu>
);

export type KeyFact = Answer & { label: string; isLoading?: boolean };

const ValueSkeleton = ({
  value,
  className,
}: {
  value: string;
  className: string;
}) => (
  <>
    <span className="sr-only">{value}</span>
    <SkeletonWrapper skeletonClassName={className}>
      <span />
    </SkeletonWrapper>
  </>
);

const FactValue = ({ value, warn }: Pick<Answer, "value" | "warn">) =>
  warn ? (
    <Badge
      variant="yellow"
      className="my-0.5 h-fit cursor-default [&_span]:normal-case"
    >
      {value}
    </Badge>
  ) : (
    <span
      title={value}
      className="line-clamp-2 text-lg font-semibold leading-snug text-dark"
    >
      {value}
    </span>
  );

const LicenseSources = ({
  sources,
  children,
}: {
  sources: LicenseSource[];
  children: ReactNode;
}) => (
  <details className="group w-full">
    <summary className="relative flex w-fit cursor-pointer list-none items-center gap-1 after:absolute after:-inset-2.5 [&::-webkit-details-marker]:hidden">
      {children}
      <ChevronDownIcon
        aria-hidden
        className="size-3 shrink-0 transition-transform group-open:rotate-180"
      />
    </summary>
    <ul className="mt-2 flex flex-col text-[13px] leading-snug text-grey">
      {sources.flatMap(({ label, licenses }) =>
        licenses.map(({ name, href, conditions }) => (
          <li key={label + (href ?? name)} className="py-1">
            {label}:{" "}
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="py-1.5 font-medium text-dark underline"
              >
                {name}
              </a>
            ) : (
              <span className="font-medium text-dark">{name}</span>
            )}
            {conditions && ` · ${conditions}`}
          </li>
        )),
      )}
    </ul>
  </details>
);

export const KeyFacts = ({ facts }: { facts: KeyFact[] }) => (
  <dl className="flex flex-wrap gap-px">
    {facts.map(({ label, value, note, info, warn, sources, isLoading }) => (
      <div
        key={label}
        className={cn(
          "min-w-[calc(50%-1px)] flex-1 bg-white px-4 py-3.5 xl:min-w-0",
          label === "License" && "max-sm:basis-full",
        )}
      >
        <dt className="flex items-center gap-1 text-xs text-grey">
          {label}
          {info && (
            <InfoTip
              label={label}
              content={info}
              placement={ToolTipPlacement.TOP}
            />
          )}
        </dt>
        <dd className="flex flex-wrap items-baseline gap-x-2">
          {isLoading ? (
            <ValueSkeleton
              value={value}
              className={cn("w-28", label === "Validation" ? "h-8" : "h-6")}
            />
          ) : sources ? (
            <LicenseSources sources={sources}>
              <FactValue value={value} warn={warn} />
            </LicenseSources>
          ) : (
            <FactValue value={value} warn={warn} />
          )}
          {note && (
            <span className="text-[13px] leading-snug text-grey">{note}</span>
          )}
        </dd>
      </div>
    ))}
  </dl>
);

export const Box = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="flex min-w-0 flex-col gap-2.5 rounded-lg bg-gray-white p-4 text-sm">
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);

export const ClassSplit = ({
  shares,
  loadingRows,
}: {
  shares: ClassShare[];
  /** How many classes to keep room for while the features load; 0 once they have. */
  loadingRows: number;
}) => {
  if (loadingRows > 0)
    return (
      <SkeletonWrapper
        skeletonClassName="rounded-lg"
        height={88 + 24 * loadingRows}
      >
        <div />
      </SkeletonWrapper>
    );
  if (shares.length === 0) return null;
  return (
    <Box title="Classes">
      <div aria-hidden className="flex h-3 overflow-hidden rounded-sm">
        {shares.map(({ label, color, percent }) => (
          <span
            key={label}
            style={{ width: `${percent}%`, backgroundColor: color }}
          />
        ))}
      </div>
      <ul>
        {shares.map(({ label, color, count, percent }) => (
          <li key={label} className="flex items-center gap-2 py-0.5">
            <span
              aria-hidden
              className="size-3 shrink-0"
              style={{ backgroundColor: color }}
            />
            <span className="min-w-0 flex-1 break-words">{label}</span>
            <span className="tabular-nums">{count.toLocaleString()}</span>
            <span className="w-14 text-right tabular-nums text-grey">
              {percent.toFixed(1)}%
            </span>
          </li>
        ))}
      </ul>
    </Box>
  );
};

export type Fact = {
  label: string;
  value: string;
  copy?: { text: string; what: string };
  mono?: boolean;
  isLoading?: boolean;
};

type FactGroup = { title: string; facts: Fact[] };

export const FactList = ({ title, facts }: FactGroup) => (
  <Box title={title}>
    <dl className="grid gap-y-1.5">
      {facts.map(({ label, value, copy, mono, isLoading }) => (
        <div key={label} className="grid grid-cols-[104px_minmax(0,1fr)] gap-3">
          <dt className="text-grey">{label}</dt>
          <dd className="flex min-w-0 items-center gap-2.5">
            {isLoading ? (
              <ValueSkeleton value={value} className="h-5 w-32" />
            ) : (
              <span
                className={cn(
                  "min-w-0",
                  mono ? "break-all font-mono text-[13px]" : "break-words",
                )}
              >
                {value}
              </span>
            )}
            {copy && (
              <span className="shrink-0 px-2">
                <CopyButton
                  text={copy.text}
                  tooltipContent={`Copy ${copy.what}`}
                  size="small"
                  iconClassName="!size-3.5 text-grey"
                />
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  </Box>
);

const Code = ({
  text,
  what,
  wrap = false,
  isLoading = false,
}: {
  text: string;
  what: string;
  wrap?: boolean;
  isLoading?: boolean;
}) => (
  <div className="flex items-start gap-3 rounded-md bg-off-white p-3">
    <pre
      className={cn(
        "min-w-0 flex-1 font-mono text-xs leading-normal text-dark",
        wrap ? "whitespace-pre-wrap break-words" : "overflow-x-auto",
      )}
    >
      {text}
    </pre>
    {!isLoading && (
      <span className="mr-2 mt-2 shrink-0">
        <CopyButton
          text={text}
          tooltipContent={`Copy ${what}`}
          size="small"
          iconClassName="!size-3.5 text-grey"
        />
      </span>
    )}
  </div>
);

export const LoadBox = ({ code }: { code: string }) => (
  <Box title="Python">
    <Code text={code} what="Python code" />
  </Box>
);

export const LimitationsBox = ({ limits }: { limits: string[] }) => (
  <Box title="Limitations">
    <ul className="flex list-disc flex-col gap-1.5 pl-4">
      {limits.map((limit) => (
        <li key={limit}>{limit}</li>
      ))}
    </ul>
  </Box>
);

export const CiteBox = ({
  citation,
  credits,
  isLoading,
}: {
  citation: string;
  credits: string[];
  isLoading: boolean;
}) => (
  <Box title="Citation">
    <Code
      text={[citation, ...credits].join("\n")}
      what="citation"
      wrap
      isLoading={isLoading}
    />
  </Box>
);
