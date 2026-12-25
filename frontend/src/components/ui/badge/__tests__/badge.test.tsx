import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Badge } from "@/components/ui/badge";

afterEach(cleanup);

it("is a button only when it can be clicked or focused", () => {
  render(<Badge variant="yellow">Submitted</Badge>);
  expect(screen.getByText("Submitted")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();

  render(
    <Badge variant="default" onClick={() => {}}>
      Details
    </Badge>,
  );
  expect(screen.getByRole("button", { name: "Details" })).toBeInTheDocument();
  cleanup();

  render(
    <Badge variant="red" focusable>
      Failed
    </Badge>,
  );
  expect(screen.getByRole("button", { name: "Failed" })).toBeInTheDocument();
});
