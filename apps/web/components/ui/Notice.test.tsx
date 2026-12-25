// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Notice, type NoticeTone } from "./Notice";

afterEach(cleanup);

const cases: Array<[NoticeTone, string, "status" | "alert"]> = [
  ["info", "Info", "status"],
  ["success", "Success", "status"],
  ["warning", "Warning", "alert"],
  ["danger", "Error", "alert"],
];

describe("Notice", () => {
  it.each(cases)("%s has an icon, a word and the right role", (tone, word, role) => {
    render(<Notice tone={tone}>Something happened</Notice>);
    const box = screen.getByRole(role);
    expect(box.querySelector("svg")).not.toBeNull();
    expect(box.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(box.textContent).toContain(word);
    expect(box.textContent).toContain("Something happened");
  });

  it("defaults to info", () => {
    render(<Notice>Hello</Notice>);
    expect(screen.getByRole("status").textContent).toContain("Info");
  });

  it("takes a custom label, a title and an action", () => {
    render(
      <Notice tone="danger" label="Fout" title="Saving failed" action={<button>Retry</button>}>
        Try again
      </Notice>,
    );
    const box = screen.getByRole("alert");
    expect(box.textContent).toContain("Fout");
    expect(box.textContent).toContain("Saving failed");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("passes through props such as tabIndex and id", () => {
    render(
      <Notice tone="success" id="n" tabIndex={-1}>
        Saved
      </Notice>,
    );
    expect(screen.getByRole("status").getAttribute("tabindex")).toBe("-1");
    expect(screen.getByRole("status").id).toBe("n");
  });
});
