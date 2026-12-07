// The phone layout (visual spec §2.2, §3 PhoneTabBar, §4.2): under 720 px there
// is no sidebar; a 48 top bar and a tab bar take its place. With the Super Agent
// UI gated off (the default, `src/productGates.ts`) the tabs are Sessions (the
// account's device → workspace → session tree, the phone's first screen) and
// Library, and the avatar opens Settings; with it on they are OpenBitFun,
// Sessions and Library, and ☰ opens the conversation history. A session (a
// pushed page) draws without the tab bar.

import { expect, open, test } from "nsh/test";
import { createBackend, fleetDeviceRow, fleetObpHost, fleetSessionRow } from "./support";

const APP_SUPER_AGENT = "./fixtures/obpAppSuperAgent.tsx";
const PHONE = { width: 375, height: 812, platform: "ios" as const };
const DESKTOP = { width: 1440, height: 900, platform: "macos" as const };
const MEDIUM = { width: 860, height: 800, platform: "macos" as const };
const ENTRY = { protocol: 1, cursorState: {}, deviceId: "dev-a" };

function host() {
  const backend = createBackend();
  return fleetObpHost(backend, {
    fleet: ENTRY,
    navigator: {
      revision: 2,
      full: true,
      removedDeviceIds: [],
      totals: { running: 0, waiting: 2, unread: 0 },
      devices: [
        fleetDeviceRow("dev-a", "MacBook", [
          {
            workspaceId: "workspace-1",
            name: "openbitfun",
            rootPath: "/repo",
            isHostCurrent: true,
            sessions: [fleetSessionRow("dev-a", "workspace-1", "session-1", "NSH skeleton")],
          },
        ], { isClientDevice: true }),
      ],
    },
  });
}

test("a phone opens on Sessions, the device tree, with Library as the other tab", async () => {
  const entry = host();
  const app = await open("./fixtures/obpApp.tsx", { ...PHONE, host: { handlers: entry.handlers } });
  await app.waitFor("phone-tab-bar");
  for (const tab of ["all-sessions", "library"]) {
    expect([tab, app.shows(`phone-tab-${tab}`)]).toEqual([tab, true]);
  }
  expect(app.shows("phone-tab-inbox")).toBe(false);
  expect(app.shows("phone-tab-openbitfun")).toBe(false);
  expect(app.shows("phone-history")).toBe(false);
  // The first screen is the tree: this device, its workspace, then its sessions.
  await app.waitFor("label:session-list-scene");
  await app.waitFor("NSH skeleton");
  expect(app.texts().some(text => text.includes("Super Agent"))).toBe(false);
  // The avatar on the first screen opens Settings, a pushed page without the tab bar.
  await app.press("phone-account");
  await app.waitFor("text:Preferences");
  expect(app.shows("phone-tab-bar")).toBe(false);
  await app.press("phone-back");
  await app.waitFor("phone-tab-bar");
});

test("with Super Agent on, a phone gets its three tabs and the top bar instead of the sidebar", async () => {
  const entry = host();
  const app = await open(APP_SUPER_AGENT, { ...PHONE, host: { handlers: entry.handlers } });
  await app.waitFor("phone-tab-bar");
  for (const tab of ["openbitfun", "all-sessions", "library"]) {
    expect([tab, app.shows(`phone-tab-${tab}`)]).toEqual([tab, true]);
  }
  expect(app.shows("phone-tab-inbox")).toBe(false);
  expect(app.shows("nav-all-sessions")).toBe(false);
  expect(app.shows("phone-top-bar")).toBe(true);

  // Tabs switch destinations and the top bar names them.
  await app.press("phone-tab-library");
  await app.waitFor("library-tab-assistants");
  await app.press("phone-tab-all-sessions");
  await app.waitFor("label:session-list-scene");
  await app.press("phone-tab-openbitfun");
  await app.waitUntil(() => app.texts().includes("Super Agent"));
});

test("with Super Agent on, ☰ opens the conversation history as a drawer, and the avatar opens Settings", async () => {
  const entry = host();
  const app = await open(APP_SUPER_AGENT, { ...PHONE, host: { handlers: entry.handlers } });
  await app.waitFor("phone-history");
  await app.press("phone-history");
  await app.waitFor("phone-history-drawer");
  await app.press("compact-drawer-scrim");
  await app.waitUntil(() => !app.shows("phone-history-drawer"));
  await app.press("phone-account");
  await app.waitFor("text:Preferences");
  expect(app.shows("phone-tab-bar")).toBe(false);
});

test("a session opened on a phone is a pushed page without the tab bar", async () => {
  const entry = host();
  const app = await open("./fixtures/obpApp.tsx", { ...PHONE, host: { handlers: entry.handlers } });
  await app.press("phone-tab-all-sessions");
  await app.press("label:NSH skeleton");
  await app.waitUntil(() => !app.shows("phone-tab-bar"));
  expect(app.shows("phone-top-bar")).toBe(false);
});

test("user and assistant message actions have the same compact spacing on a phone", async () => {
  const app = await open("./fixtures/obpApp.tsx", { ...PHONE, host: { handlers: host().handlers } });
  await app.waitFor("label:NSH skeleton");
  await app.press("label:NSH skeleton");
  await app.waitFor("fork-turn-turn-2");

  const answerCopy = app.layout("copy-answer-turn-2")!;
  const fork = app.layout("fork-turn-turn-2")!;
  const actions = app.layout("id:message-actions-turn-2")!;
  const userCopy = app.layout("copy-user-message-turn-2|user|Add the plan and fix the imports.")!;
  for (const button of [userCopy, actions]) {
    expect(button.width).toBe(answerCopy.width);
    expect(button.height).toBe(answerCopy.height);
  }
  const gap = fork.x - (answerCopy.x + answerCopy.width);
  expect(actions.x - (userCopy.x + userCopy.width)).toBe(gap);
});

test("a wrapped turn footer on a phone expands vertically without overlapping the next user message", async () => {
  const backend = createBackend();
  const baseInvoke = backend.handlers["openbitfun.invoke"];
  backend.handlers["openbitfun.invoke"] = (data: unknown) => {
    const args = (data ?? {}) as { action?: string; request?: Record<string, unknown> };
    if (args.action === "load_session_turns" && args.request?.session_id === "session-1") {
      return {
        ok: true,
        value: [
          {
            turnId: "turn-1",
            turnIndex: 0,
            status: "completed",
            modelName: "DeepSeek-V4.1-Flash-1017-Long-Model-Name",
            durationMs: 2272100,
            tokenUsage: { inputTokens: 13_400_000, outputTokens: 62_900, cachedTokens: 13_300_000 },
            userMessage: { content: "First question" },
            modelRounds: [{ assistantMessage: { content: "First reply." } }],
          },
          {
            turnId: "turn-2",
            turnIndex: 1,
            status: "completed",
            userMessage: { content: "Follow-up question after long metadata" },
            modelRounds: [{ assistantMessage: { content: "Second reply." } }],
          },
        ],
        transport: "dev",
      };
    }
    return baseInvoke(data);
  };
  const entry = fleetObpHost(backend, {
    fleet: ENTRY,
    navigator: {
      revision: 2,
      full: true,
      removedDeviceIds: [],
      totals: { running: 0, waiting: 2, unread: 0 },
      devices: [
        fleetDeviceRow("dev-a", "MacBook", [
          {
            workspaceId: "workspace-1",
            name: "openbitfun",
            rootPath: "/repo",
            isHostCurrent: true,
            sessions: [fleetSessionRow("dev-a", "workspace-1", "session-1", "NSH skeleton")],
          },
        ], { isClientDevice: true }),
      ],
    },
  });
  const app = await open("./fixtures/obpApp.tsx", { ...PHONE, host: { handlers: entry.handlers } });
  await app.waitFor("label:NSH skeleton");
  await app.press("label:NSH skeleton");
  await app.waitFor("turn-footer-turn-1");
  await app.waitFor("text:Follow-up question after long metadata");

  const copyBox = app.layout("copy-answer-turn-1")!;
  const footerBox = app.layout("turn-footer-turn-1")!;
  const nextUserBox = app.layout("text:Follow-up question after long metadata")!;
  expect(footerBox.height).toBeGreaterThan(copyBox.height);
  expect(footerBox.y + footerBox.height).toBeLessThanOrEqual(nextUserBox.y);
});

test("a phone session exposes the right sidebar beside ⋯ with touch-friendly inspector chrome and no split-only entries", async () => {
  const entry = host();
  const app = await open("./fixtures/obpApp.tsx", { ...PHONE, host: { handlers: entry.handlers } });
  await app.waitFor("label:session-list-scene");
  await app.waitFor("NSH skeleton");

  // Session list overflow menu omits desktop-only split view on phone.
  await app.press("sidebar-session-actions-session-1");
  await app.waitFor("session-menu-rename-session-1");
  expect(app.shows("session-menu-split-session-1")).toBe(false);
  await app.press("sidebar-session-actions-session-1");

  // Open the session: right sidebar sits to the left of ⋯; split button stays hidden.
  await app.press("label:NSH skeleton");
  await app.waitFor("id:session-tools-toggle");
  await app.waitFor("thread-actions-trigger");
  expect(app.shows("id:session-split-toggle")).toBe(false);
  const toolsBox = app.layout("id:session-tools-toggle")!;
  const moreBox = app.layout("thread-actions-trigger")!;
  expect(toolsBox.width).toBeGreaterThanOrEqual(44);
  expect(toolsBox.height).toBeGreaterThanOrEqual(44);
  expect(toolsBox.x + toolsBox.width).toBeLessThanOrEqual(moreBox.x + 1);

  // Opening the right sidebar fills the phone canvas without desktop dock/expand controls.
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-pane-header");
  expect(app.shows("aux-dock-toggle")).toBe(false);
  expect(app.shows("aux-expand")).toBe(false);
  expect(app.shows("aux-dock-drag-handle")).toBe(false);
  const auxHeader = app.layout("id:aux-pane-header")!;
  const closeBox = app.layout("aux-close")!;
  expect(auxHeader.height).toBe(56);
  expect(closeBox.width).toBeGreaterThanOrEqual(44);
  expect(closeBox.height).toBeGreaterThanOrEqual(44);

  // Tabs are reachable and closing returns directly to the session header.
  await app.press("aux-tab-git");
  expect(app.accessibility("aux-tab-git")?.selected).toBe(true);
  await app.press("aux-close");
  await app.waitUntil(() => !app.shows("id:aux-pane-header"));
  await app.waitFor("id:session-tools-toggle");
});

test("between 720 and 959 the sidebar is an overlay drawer; at 1200 and above it docks", async () => {
  const medium = await open("./fixtures/obpApp.tsx", { ...MEDIUM, host: { handlers: host().handlers } });
  await medium.waitFor("toggle-drawer");
  expect(medium.shows("nav-all-sessions")).toBe(false);
  await medium.press("toggle-drawer");
  await medium.waitFor("overlay-sidebar");
  await medium.press("overlay-sidebar-scrim");
  await medium.waitUntil(() => !medium.shows("overlay-sidebar"));

  const wide = await open("./fixtures/obpApp.tsx", { ...DESKTOP, host: { handlers: host().handlers } });
  await wide.waitFor("nav-library");
  expect(wide.shows("phone-tab-bar")).toBe(false);
  expect(wide.shows("global-search-trigger")).toBe(true);
  expect(wide.shows("nav-library")).toBe(true);
  expect(wide.shows("nav-inbox")).toBe(false);
  expect(wide.shows("nav-all-sessions")).toBe(false);
});
