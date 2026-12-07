import { expect, open, test } from "nsh/test";
import * as ui from "./src/index";
import { componentNames, componentRegistry, type ComponentName } from "./src/registry";

async function openSpecimen(name: ComponentName, width = 1024) {
  const app = await open("App.tsx", { width, height: 820, platform: width < 500 ? "ios" : "web", reducedMotion: true });
  const index = componentNames.indexOf(name);
  for (let step = 0; step < index; step++) await app.press("role:button[Next component]");
  await app.waitFor(`id:specimen-${name}`);
  return app;
}

test("the catalog renders every registered component through the catalog entry", async () => {
  const publicComponents = Object.entries(ui)
    .filter(([name, component]) => /^[A-Z]/u.test(name) && typeof component === "function")
    .map(([name]) => name);
  expect([...componentNames].sort()).toEqual(publicComponents.sort());
  expect(componentNames.every(name => componentRegistry[name] === ui[name])).toBe(true);
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("App.tsx", { width: 1280, height: 800, colorScheme, platform: "web", reducedMotion: true });
    for (const [index, name] of componentNames.entries()) {
      await app.waitFor(`id:specimen-${name}`);
      if (index !== componentNames.length - 1) await app.press("role:button[Next component]");
    }
  }
});

test("confirmation runs the pending action and dismisses the dialog", async () => {
  const app = await openSpecimen("ConfirmDialog");
  await app.press("role:button[Remove workspace]");
  await app.press("role:button[Remove]");
  await app.waitFor("text:Workspace removed");
});

test("the native action menu stays near its trigger and confirms in place", async () => {
  const app = await openSpecimen("DropdownMenu");
  const trigger = app.layout("Workspace actions");
  expect(trigger).not.toBeNull();
  await app.press("Workspace actions");
  await app.waitFor("role:menuitem[Rename]");
  const firstRow = app.layout("role:menuitem[Rename]");
  expect(firstRow).not.toBeNull();
  expect(Math.abs(firstRow!.x - trigger!.x)).toBeLessThan(32);
  await app.press("role:menuitem[Remove workspace]");
  await app.waitFor("remove-inline-confirm");
  await app.press("remove-confirm");
  await app.waitFor("text:Workspace removed");
});

test("the mobile select opens a choice sheet and updates the selected item", async () => {
  const app = await openSpecimen("MobileSelect", 430);
  await app.press("id:demo-mobile-select");
  await app.press("role:button[Remote workspace]");
  await app.waitFor("id:demo-mobile-select");
  expect(app.texts()).toContain("Remote workspace");
});

test("a questionnaire makes a selected custom response editable and requires its value", async () => {
  const app = await openSpecimen("AskUser");
  await app.press("role:radio[Another workspace]");
  await expect(app.press("role:button[Submit]")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.type("id:ask-workspace-name", "Test workspace");
  await app.press("role:button[Submit]");
  await app.waitFor("text:Submitted");
});

test("the combobox filters choices and reports the selected value", async () => {
  const app = await openSpecimen("Combobox");
  await app.type("id:demo-combo-query", "Remote");
  await app.press("role:option[Remote workspace]");
  await app.waitFor("text:remote");
});

test("the listbox reports a pressed option", async () => {
  const app = await openSpecimen("Listbox");
  await app.press("role:option[Remote workspace]");
  await app.waitFor("text:Selected remote");
});
