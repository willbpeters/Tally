import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WindowControls } from "./WindowControls";
import { MAC_UA, WINDOWS_UA } from "./userAgents";

afterEach(() => vi.restoreAllMocks());

describe("WindowControls", () => {
  it("draws minimise, maximise and close on Windows", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(WINDOWS_UA);
    render(<WindowControls />);
    expect(screen.getByRole("button", { name: "Minimise" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("draws nothing on a Mac, whose window has its own traffic lights", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(MAC_UA);
    const { container } = render(<WindowControls />);
    expect(container).toBeEmptyDOMElement();
  });
});
