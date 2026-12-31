import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Head } from "@/components/seo";
import { Spinner } from "@/components/ui/spinner";
import {
  DetailHeader,
  type KeyFact,
  KeyFacts,
} from "@/features/dataset-catalog/components/detail-parts";
import type {
  CatalogEntry,
  CatalogKind,
} from "@/features/dataset-catalog/types";
import { kindNoun, listPath } from "@/features/dataset-catalog/utils/entries";

export const DetailMessage = ({
  kind,
  children,
}: {
  kind: CatalogKind;
  children?: string;
}) => (
  <div
    role="status"
    className="flex min-h-[60vh] flex-col items-center justify-center text-grey"
  >
    {children ? (
      <>
        <p>{children}</p>
        <Link
          to={listPath(kind)}
          className="mt-3 flex min-h-11 items-center font-medium text-primary underline"
        >
          See all {kindNoun(kind, 2)}
        </Link>
      </>
    ) : (
      <>
        <Spinner style={{ fontSize: "2rem" }} />
        <span className="sr-only">Loading</span>
      </>
    )}
  </div>
);

type DetailLayoutProps = {
  entry: CatalogEntry;
  advanced: boolean;
  actions: ReactNode;
  links?: ReactNode;
  factRows: KeyFact[][];
  map: ReactNode;
  side: ReactNode;
  boxes: ReactNode[];
  below?: ReactNode;
};

export const DetailLayout = ({
  entry,
  advanced,
  actions,
  links,
  factRows,
  map,
  side,
  boxes,
  below,
}: DetailLayoutProps) => {
  return (
    <div className="mb-20 flex flex-col text-dark">
      <Head title={`#${entry.id} ${entry.title}`} />
      <DetailHeader
        entry={entry}
        advanced={advanced}
        action={actions}
        links={links}
      />
      <div className="mt-5 flex flex-col gap-px overflow-hidden rounded-lg border border-gray-border bg-gray-border">
        {factRows.map((facts, index) => (
          <KeyFacts key={index} facts={facts} />
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">{map}</div>
        <aside aria-label="Details" className="flex min-w-0 flex-col gap-4">
          {side}
        </aside>
      </div>
      <div className="mt-8 grid gap-6 empty:hidden lg:grid-cols-2 lg:items-start lg:[&>:last-child:nth-child(odd)]:col-span-2">
        {boxes}
      </div>
      {below && <div className="mt-8 flex flex-col gap-8">{below}</div>}
    </div>
  );
};
