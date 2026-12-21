// The appearance store and dialog (docs/plans/phase-7.md, "Theme system" and "Settings dialog").
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppearanceDialog } from "./Appearance";
import {
  DEFAULT_APPEARANCE,
  effectiveMode,
  getAppearance,
  initAppearance,
  parseAppearance,
  resetAppearanceForTests,
  setAppearance,
  startSession,
  THEME_EVENT,
} from "./theme";

const root = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  resetAppearanceForTests();
});

afterEach(() => cleanup());

describe("appearance store", () => {
  it("falls back field by field from a missing, broken or foreign stored value", () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("not json")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance('{"theme":"nope","mode":"dark","reduceMotion":true,"reduceTransparency":"yes"}')).toEqual({
      ...DEFAULT_APPEARANCE,
      mode: "dark",
      reduceMotion: true,
    });
  });

  it("applies a change live on <html>, tells listeners, and saves it", () => {
    initAppearance();
    let events = 0;
    window.addEventListener(THEME_EVENT, () => events++);
    setAppearance({ theme: "glass", mode: "light", reduceTransparency: true, reduceMotion: true });
    expect(root.dataset.theme).toBe("glass");
    expect(root.dataset.mode).toBe("light");
    expect(root.dataset.transparency).toBe("reduce");
    expect(root.dataset.motion).toBe("reduce");
    expect(events).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem("lantern.appearance")!).theme).toBe("glass");
  });

  it("restores the saved theme on the next start", () => {
    localStorage.setItem("lantern.appearance", JSON.stringify({ ...DEFAULT_APPEARANCE, theme: "glass", mode: "dark" }));
    initAppearance();
    expect(root.dataset.theme).toBe("glass");
    expect(root.dataset.mode).toBe("dark");
  });

  it("keeps test mode's appearance apart, and never saves a launch flag", () => {
    localStorage.setItem("lantern.appearance", JSON.stringify({ ...DEFAULT_APPEARANCE, theme: "glass" }));
    initAppearance();
    startSession({ test_mode: true, theme: "classic", mode: "light" });
    expect(root.dataset.theme).toBe("classic");
    expect(root.dataset.mode).toBe("light");
    expect(localStorage.getItem("lantern.test.appearance")).toBeNull(); // the flag wasn't saved
    setAppearance({ theme: "classic" });
    expect(JSON.parse(localStorage.getItem("lantern.test.appearance")!).theme).toBe("classic");
    expect(JSON.parse(localStorage.getItem("lantern.appearance")!).theme).toBe("glass"); // the real one untouched
    startSession({ test_mode: false, theme: "../evil", mode: "sepia" });
    expect(root.dataset.theme).toBe("classic"); // unknown flag values are ignored
  });

  it("keeps a launch flag out of storage when another setting is changed later (code review, Phase 7)", () => {
    initAppearance();
    startSession({ test_mode: false, theme: "aurora", mode: "dark" });
    setAppearance({ reduceMotion: true });
    expect(root.dataset.theme).toBe("aurora"); // the flag still shows for this run
    const saved = JSON.parse(localStorage.getItem("lantern.appearance")!);
    expect(saved).toEqual({ ...DEFAULT_APPEARANCE, reduceMotion: true });
  });

  it("uses a theme's own mode when it has only one", () => {
    expect(effectiveMode({ ...DEFAULT_APPEARANCE, theme: "unknown", mode: "light" })).toBe("dark");
    expect(effectiveMode({ ...DEFAULT_APPEARANCE, theme: "glass", mode: "light" })).toBe("light");
    expect(effectiveMode({ ...DEFAULT_APPEARANCE, theme: "aurora", mode: "light" })).toBe("dark");
  });

  it("tracks window visibility on <html> so animated themes pause while hidden", () => {
    initAppearance();
    expect(root.dataset.hidden).toBe("false");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(root.dataset.hidden).toBe("true");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(root.dataset.hidden).toBe("false");
  });
});

describe("Appearance dialog", () => {
  it("switches the theme and mode live and toggles the comfort settings", () => {
    initAppearance();
    render(<AppearanceDialog open onClose={() => {}} />);
    fireEvent.click(screen.getByRole("radio", { name: "Glassmorphism" }));
    expect(root.dataset.theme).toBe("glass");
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(root.dataset.mode).toBe("light");
    fireEvent.click(screen.getByRole("checkbox", { name: "Reduce transparency" }));
    expect(root.dataset.transparency).toBe("reduce");
    fireEvent.click(screen.getByRole("checkbox", { name: "Reduce motion" }));
    expect(root.dataset.motion).toBe("reduce");
    expect(getAppearance()).toMatchObject({ theme: "glass", mode: "light", reduceTransparency: true, reduceMotion: true });
    fireEvent.click(screen.getByRole("radio", { name: /Aurora/ }));
    expect(root.dataset.theme).toBe("aurora");
    expect(root.dataset.mode).toBe("dark"); // dark-only theme overrides Light
    expect(screen.getByText(/dark mode only/i)).toBeTruthy();
  });

  it("closes on Escape and on Done", () => {
    initAppearance();
    let closed = 0;
    render(<AppearanceDialog open onClose={() => closed++} />);
    fireEvent.keyDown(screen.getByRole("heading", { name: "Appearance" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close appearance" }));
    expect(closed).toBe(2);
  });

  it("gives focus back to the button that opened it", () => {
    initAppearance();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { rerender } = render(<AppearanceDialog open onClose={() => {}} />);
    act(() => screen.getAllByRole("radio")[0].focus()); // focus is inside the dialog, so the return is real
    expect(document.activeElement).not.toBe(opener);
    act(() => rerender(<AppearanceDialog open={false} onClose={() => {}} />));
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
