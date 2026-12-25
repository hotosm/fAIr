import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  FactList,
  KeyFacts,
} from "@/features/dataset-catalog/components/detail-parts";
import { LOADING } from "@/features/dataset-catalog/utils/files-and-facts";

afterEach(cleanup);

it.each([
  ["the key facts", KeyFacts],
  [
    "a box",
    ({ facts }: { facts: { label: string; value: string }[] }) => (
      <FactList title="Imagery" facts={facts} />
    ),
  ],
])("shows a skeleton for a value that loads in %s", (_, Facts) => {
  const { container, rerender } = render(
    <Facts facts={[{ label: "License", ...LOADING }]} />,
  );
  expect(container.querySelector(".animate-pulse")).toBeInTheDocument();

  rerender(<Facts facts={[{ label: "License", value: "CC BY 4.0" }]} />);
  expect(container.querySelector(".animate-pulse")).toBeNull();
  expect(screen.getByText("CC BY 4.0")).toBeInTheDocument();
});
