import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import Home from "@/app/page";

test("the documentation link opens the Next.js docs in a separate tab", () => {
  render(<Home />);

  const link = screen.getByRole<HTMLAnchorElement>("link", {
    name: "Documentation",
  });
  const destination = new URL(link.href);

  expect(destination.origin).toBe("https://nextjs.org");
  expect(destination.pathname).toBe("/docs");
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  expect(link.relList.contains("noreferrer")).toBe(true);
});
