import { expect, open, test } from "nsh/test";

const PREVIEW = "./fixtures/designSystemControls.tsx";

test("shared controls lay out at the native design-system sizes", async () => {
  const app = await open(PREVIEW, { platform: "windows", width: 840, height: 620 });
  await app.waitFor("id:reference-button");
  expect(app.layout("id:reference-button")?.height).toBe(40);
  expect(app.layout("id:reference-icon-xs")?.height).toBe(24);
  expect(app.layout("id:reference-icon-standard")?.width).toBe(30);
  expect(app.layout("id:reference-field")?.height).toBe(32);
  expect(app.layout("id:reference-clear")?.width).toBe(22);
});

test("search panel keeps its footer and respects readonly when clearing", async () => {
  const app = await open(PREVIEW, { platform: "windows", width: 840, height: 620 });
  await app.waitFor("text:Search this project");
  expect(app.shows("id:reference-panel-clear")).toBe(true);
  expect(app.enabled("id:reference-panel-clear")).toBe(false);
  await app.press("id:reference-clear");
  await app.waitFor("id:reference-clear", { state: "gone" });
  expect(app.shows("text:Search this project")).toBe(true);
});

test("fill and icon button loading preserve geometry and block activation", async () => {
  const app = await open(PREVIEW, { platform: "windows", width: 840, height: 620 });
  await app.waitFor("id:reference-fill");
  const buttonSize = app.layout("id:reference-fill");
  const iconSize = app.layout("id:reference-round");
  await app.press("id:reference-fill");
  await app.waitUntil(() => !app.enabled("id:reference-round"));
  expect(app.enabled("id:reference-fill")).toBe(false);
  expect(app.layout("id:reference-fill")).toEqual(buttonSize);
  expect(app.layout("id:reference-round")).toEqual(iconSize);
});

test("the shared switch preserves checked state, geometry, and disabled behavior", async () => {
  const app = await open(PREVIEW, { platform: "windows", width: 840, height: 620 });
  const control = "id:reference-switch";
  const disabled = "id:reference-disabled-switch";
  await app.waitFor(control);
  const size = app.layout(control);
  expect(app.accessibility(control)?.checked).toBe("false");
  await app.press(control);
  expect(app.accessibility(control)?.checked).toBe("true");
  expect(app.accessibility(disabled)?.checked).toBe("true");
  expect(app.enabled(disabled)).toBe(false);
  expect(app.layout(control)).toEqual(size);
});
