// Regression suite covering the 7-item workspace UX upgrade:
// 1. Dual 2-session split view + 4-zone layout (Sidebar + 2 Sessions + AuxPane) + bottom-docked AuxPane
// 2. Removal of clipboard Attach paperclip button
// 3. Styled file attachment chips + long-paste auto-save to <workspace>/.openbitfun/pasted/
// 4. Compact square composer image thumbnails (no filename text) + Image Lightbox (composer & transcript)
// 5. Simplified `...` menu without Open tabs / hidden caches, `/goal` & `/btw` in slash commands
// 6. Complete `/` slash commands + searchable Skills (`get_mode_skill_configs` -> `[$SkillName] `) + `/usage`
// 7. `@` immediate workspace files & folders browsing (`explorer_get_children`), folder drill-down, live search, and styled chips

import { expect, open, test } from "nsh/test";
import { clearComposer, composerValue, createBackend, fleetDeviceRow, fleetObpHost, fleetSessionRow, openSession, openSessionToolTab } from "./support";

const DESKTOP = { width: 1440, height: 900, platform: "macos" as const };

type Handler = (request: Record<string, unknown>) => unknown;

function withCommands(backend: ReturnType<typeof createBackend>, handlers: Record<string, Handler>) {
  const sent: Record<string, Array<Record<string, unknown>>> = {};
  const base = backend.handlers["openbitfun.invoke"];
  backend.handlers["openbitfun.invoke"] = (data: unknown) => {
    const args = (data ?? {}) as { action?: string; request?: Record<string, unknown>; raw?: Record<string, unknown> };
    const action = args.action ?? "";
    const handler = handlers[action];
    if (!handler) return base(data);
    const request = (args.request ?? args.raw ?? {}) as Record<string, unknown>;
    (sent[action] ??= []).push(request);
    try {
      return { ok: true, value: handler(request), transport: "dev" };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), transport: "dev" };
    }
  };
  return sent;
}

test("dual 2-session split view streams concurrently, coexists with right AuxPane (4 zones), and docks AuxPane to bottom", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Port the session list.");

  // Open two sessions side by side from the header.
  await app.press("id:session-header >> id:session-split-toggle");
  await app.waitFor("id:primary-session-pane");
  await app.waitFor("id:secondary-session-pane");
  await app.waitFor("Port the terminal.");
  expect(app.shows("session-split-handle")).toBe(true);
  expect(app.texts()).toContain("Port the session list.");
  expect(app.texts()).toContain("Port the terminal.");

  // Open right AuxPane (Files) while split view is active -> all 4 zones coexist simultaneously!
  await app.press("id:session-tools-toggle");
  await app.waitFor("aux-split-handle-right");
  expect(app.shows("id:primary-session-pane")).toBe(true);
  expect(app.shows("id:secondary-session-pane")).toBe(true);
  expect(app.shows("aux-dock-toggle")).toBe(true);

  // Send a message from Pane 1 AND stream chunks into BOTH Pane 0 and Pane 1 concurrently.
  await app.type("secondary-composer", "Check terminal status");
  await app.press("secondary-send-turn");
  await app.waitUntil(() =>
    backend.calls.some(
      c => c.action === "submit_user_message" && (c.request as Record<string, unknown>)?.sessionId === "session-2",
    ),
  );

  await app.host.send("openbitfun.event", {
    event: "agentic://dialog-turn-started",
    payload: { sessionId: "session-1", turnId: "t-live-1", userInput: "Ping primary" },
  });
  await app.host.send("openbitfun.event", {
    event: "agentic://dialog-turn-started",
    payload: { sessionId: "session-2", turnId: "t-live-2", userInput: "Check terminal status" },
  });
  await app.host.send("openbitfun.event", {
    event: "agentic://text-chunk",
    payload: { sessionId: "session-1", turnId: "t-live-1", roundId: "r-p1", text: "Primary live stream OK" },
  });
  await app.host.send("openbitfun.event", {
    event: "agentic://text-chunk",
    payload: { sessionId: "session-2", turnId: "t-live-2", roundId: "r-p2", text: "Secondary live stream OK" },
  });
  await app.waitFor("Primary live stream OK");
  await app.waitFor("Secondary live stream OK");

  // Dock AuxPane to the bottom (top/bottom stacked layout) and verify horizontal split handle.
  await app.press("aux-dock-toggle");
  await app.waitFor("aux-split-handle-bottom");
  expect(app.shows("id:primary-session-pane")).toBe(true);
  expect(app.shows("id:secondary-session-pane")).toBe(true);

  // Toggle AuxPane back to right.
  await app.press("aux-dock-toggle");
  await app.waitFor("aux-split-handle-right");

  // Close the secondary split pane to return cleanly to a single session; the split toggle reappears.
  await app.press("session-pane-close-1");
  await app.waitFor("id:secondary-session-pane", { state: "gone" });
  expect(app.shows("id:session-header >> id:session-split-toggle")).toBe(true);
  expect(app.texts()).not.toContain("Secondary live stream OK");
  await app.press("aux-tab-git");
  expect(app.accessibility("aux-tab-git")?.selected).toBe(true);
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-pane-header", { state: "gone" });
  await app.press("id:session-tools-toggle");
  await app.waitFor("aux-tab-git");
  expect(app.accessibility("aux-tab-git")?.selected).toBe(true);
});

test("a narrow inspector lists all tools and keeps its selection when resized", async () => {
  const backend = createBackend({ configs: { app: { language: "zh-CN" } } });
  const app = await open("../App.tsx", {
    ...DESKTOP,
    storage: {
      "openbitfun.nsh.locale.v1": "zh-CN",
      "openbitfun.nsh.shell-layout.v1": JSON.stringify({ auxPaneWidth: 400 }),
    },
    host: { handlers: backend.handlers },
  });
  await openSession(app, "NSH skeleton");
  await app.press("id:session-tools-toggle");
  for (const tab of ["git", "files", "terminal", "browser", "whiteboard", "space"]) {
    expect(app.shows(`aux-tab-${tab}`)).toBe(true);
  }
  await app.press("aux-tab-terminal");
  expect(app.accessibility("aux-tab-terminal")?.selected).toBe(true);
  await app.drag("aux-split-handle-right", { x: -260 });
  await app.waitFor("aux-tab-terminal");
  expect(app.accessibility("aux-tab-terminal")?.selected).toBe(true);
  await app.drag("aux-split-handle-right", { x: 260 });
  await app.waitFor("aux-tab-terminal");
  expect(app.accessibility("aux-tab-terminal")?.selected).toBe(true);
});

test("session panel layout keeps overlay geometry separate from docking and the composer reachable", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", {
    ...DESKTOP,
    storage: { "openbitfun:sessionOverlayWidth": "360" },
    host: { handlers: backend.handlers },
  });
  await openSession(app, "NSH skeleton");
  const primary = "id:primary-session-pane";
  await app.waitFor(primary);
  const fullWidth = app.layout(primary)!.width;
  await app.type("composer", "Keep this draft");
  await app.press("id:session-tools-toggle");
  await app.waitFor("aux-split-handle-right");
  const dockedWidth = app.layout("id:session-panel-docked-pane")!.width;
  expect(app.layout(primary)!.width).toBeLessThan(fullWidth);

  const pickLayout = async (mode: "split" | "overlay") => {
    await app.press("Settings");
    await app.press("nav-settings-page-appearance");
    await app.press("id:session-panel-layout");
    await app.press(`label:session-panel-${mode}`);
    await app.waitUntil(() => app.storage()["openbitfun:sessionPaneDisplayMode"] === mode);
    await openSession(app, "NSH skeleton");
  };

  await pickLayout("overlay");
  const overlay = "id:session-panel-overlay-pane";
  await app.waitFor(overlay);
  expect(app.shows("aux-pane-sheet-scrim")).toBe(false);
  expect(app.layout(primary)!.width).toBe(fullWidth);
  expect(app.layout(overlay)!.width).toBeLessThan(dockedWidth);
  expect(composerValue(app)).toBe("Keep this draft");
  const panel = app.layout(overlay)!;
  const composer = app.layout("composer")!;
  expect(composer.x + composer.width).toBeLessThan(panel.x);

  await app.drag("aux-overlay-split-handle-right", { x: -70 });
  await app.waitUntil(() => Number(app.storage()["openbitfun:sessionOverlayWidth"]) > 400);
  expect(app.layout(primary)!.width).toBe(fullWidth);
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  const secondary = app.layout("id:secondary-session-pane")!;
  expect(secondary.x + secondary.width).toBeLessThanOrEqual(app.layout(overlay)!.x + 1);
  await app.press("session-pane-close-1");
  await app.waitFor("id:secondary-session-pane", { state: "gone" });
  await app.press("aux-dock-toggle");
  await app.waitFor("aux-split-handle-bottom");
  expect(app.shows(overlay)).toBe(false);
  await app.press("aux-dock-toggle");
  await app.waitFor(overlay);

  await pickLayout("split");
  await app.waitFor("aux-split-handle-right");
  expect(app.layout("id:session-panel-docked-pane")!.width).toBe(dockedWidth);
  expect(composerValue(app)).toBe("Keep this draft");
});

test("long text paste (>50 lines or >1000 chars) auto-saves to .openbitfun/pasted/ and attaches a styled chip", async () => {
  const backend = createBackend();
  const sent = withCommands(backend, {
    create_directory: () => null,
    write_file_content: () => null,
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Message");

  // Short paste stays inline in the composer and writes nothing to disk.
  await app.paste("composer", { text: "short snippet" });
  await app.waitUntil(() => composerValue(app) === "short snippet");
  expect(sent.write_file_content ?? []).toHaveLength(0);

  // Clear and paste >50 lines: auto-saved into `<workspace>/.openbitfun/pasted/pasted-*.txt`.
  await clearComposer(app);
  const longText = Array.from({ length: 55 }, (_, i) => `log line ${i + 1}: payload entry`).join("\n");
  await app.paste("composer", { text: longText });

  await app.waitUntil(() => (sent.write_file_content ?? []).length === 1);
  expect(sent.create_directory?.[0]).toMatchObject({
    workspaceId: "workspace-1",
    path: "/repo/.openbitfun/pasted",
  });
  const writeReq = sent.write_file_content![0]!;
  expect(String(writeReq.filePath)).toMatch(/^\/repo\/\.openbitfun\/pasted\/pasted-\d{8}-\d{6}-[0-9a-f]{4}\.txt$/);
  expect(writeReq.content).toBe(longText);
  // Composer input stays clean (not flooded with 55 lines) and renders the pasted file identically to normal file chips (TXT badge + filename, no line-count badge).
  expect(composerValue(app)).toBe("");
  expect(app.texts()).toContain("TXT");
  expect(app.texts().some(t => /^pasted-\d{8}-\d{6}-[0-9a-f]{4}$/.test(t))).toBe(true);
  expect(app.texts().some(t => /lines|行/.test(t))).toBe(false);

  // Sending serializes the styled chip as `#file:.openbitfun/pasted/...`.
  await app.type("composer", "Analyze these logs");
  await app.press("Send");
  const submitted = backend.calls.find(c => c.action === "submit_user_message")?.request as Record<string, unknown>;
  expect(String(submitted?.text)).toMatch(/^Analyze these logs #file:\.openbitfun\/pasted\/pasted-.*\.txt$/);
});

test("transcript and composer images open click-to-preview Image Lightbox while hiding composer filenames", async () => {
  const TINY_PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
  const backend = createBackend();
  withCommands(backend, {
    get_session_transcript_view: () => ({
      sessionId: "session-1",
      mode: "full",
      hasEarlier: false,
      turns: [
        {
          turnId: "turn-img-1",
          turnIndex: 0,
          kind: "user_dialog",
          status: "done",
          settled: true,
          user: {
            id: "u-img-1",
            text: "Look at this mockup",
            timestampMs: 1763150000000,
            images: [{ name: "mockup.png", dataUrl: TINY_PNG }],
          },
          items: [{ kind: "text", id: "ans-1", roundIndex: 0, text: "Looks great!" }],
          startTimeMs: 1763150000000,
          assistantTimestampMs: 1763150001000,
        },
      ],
    }),
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("user-image-mockup.png");

  // Clicking an image in the conversation transcript opens the lightbox.
  await app.press("user-image-mockup.png");
  await app.waitFor("image-lightbox-dialog");
  await app.press("image-lightbox-close");
  await app.waitFor("image-lightbox-dialog", { state: "gone" });

  // Pasting an image into composer renders a compact square thumbnail WITHOUT filename text
  // and clicking it opens the lightbox too.
  expect(app.shows("Attach")).toBe(false);
  await app.paste("composer", { uris: ["file:///tmp/design-draft.png"] });
  await app.waitFor("attachment-preview-attachment-drop-1");
  expect(app.texts()).not.toContain("design-draft.png");
  await app.press("attachment-preview-attachment-drop-1");
  await app.waitFor("image-lightbox-dialog");
  await app.press("image-lightbox-close");
  await app.waitFor("image-lightbox-dialog", { state: "gone" });
});

test("slash keyboard navigation keeps commands and skills visible across scroll boundaries and wrapping", async () => {
  const backend = createBackend();
  const skills = Array.from({ length: 6 }, (_, idx) => `test-skill-${idx}`);
  withCommands(backend, {
    get_mode_skill_configs: () => skills.map(name => ({ key: name, name, description: `Run ${name}`, enabled: true })),
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });
  await openSession(app, "NSH skeleton");
  await app.type("composer", "/");
  await app.waitFor("slash-skill-test-skill-5");
  const rows = [
    ...["compact", "init", "reload", "model", "goal", "btw", "review", "usage"].map(id => `slash-command-${id}`),
    ...skills.map(name => `slash-skill-${name}`),
  ];
  const expectVisible = (selector: string) => {
    expect(app.accessibility(selector)?.selected).toBe(true);
    const viewport = app.layout("id:slash-command-list")!;
    const row = app.layout(selector)!;
    expect(row.y).toBeGreaterThanOrEqual(viewport.y - 1);
    expect(row.y + row.height).toBeLessThanOrEqual(viewport.y + viewport.height + 1);
  };
  expectVisible(rows[0]);
  for (const row of rows.slice(1)) {
    await app.keyboard.press("down");
    expectVisible(row);
  }
  await app.keyboard.press("down");
  expectVisible(rows[0]);
  await app.keyboard.press("up");
  expectVisible(rows[rows.length - 1]);
  for (const row of rows.slice(0, -1).reverse()) {
    await app.keyboard.press("up");
    expectVisible(row);
  }
  expect(composerValue(app)).toBe("/");
  // Filtering resets the highlight and scrolling; Return inserts the visible skill.
  await app.keyboard.press("up");
  await clearComposer(app);
  await app.type("composer", "/test-skill");
  await app.waitFor("slash-skill-test-skill-0");
  expectVisible("slash-skill-test-skill-0");
  for (const skill of skills.slice(1)) {
    await app.keyboard.press("down");
    expectVisible(`slash-skill-${skill}`);
  }
  await app.submit("composer");
  await app.waitFor("composer-prompt-reference-skill-test-skill-5");
  await app.waitFor("id:slash-command-list", { state: "gone" });
  expect(backend.actions()).not.toContain("submit_user_message");
});

test("slash menu includes /goal, /btw, /review, /usage and searchable Skills inserting [$SkillName]", async () => {
  const backend = createBackend();
  const sent = withCommands(backend, {
    get_mode_skill_configs: () => [
      { key: "code-review", name: "code-review", description: "Audit diffs for correctness", enabled: true },
      { key: "release-notes", name: "release-notes", description: "Draft changelog notes", enabled: true },
      { key: "disabled-skill", name: "disabled-skill", description: "Hidden when disabled", enabled: false },
    ],
    get_session_usage_report: () => ({
      tokens: { source: "token_usage_records", inputTokens: 1200, outputTokens: 450, totalTokens: 1650 },
    }),
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Message");

  // Typing `/` loads slash skills lazily and lists built-in commands + enabled skills (excluding disabled skills).
  await app.type("composer", "/");
  await app.waitUntil(() => (sent.get_mode_skill_configs ?? []).length > 0);
  await app.waitFor("slash-command-goal");
  await app.waitFor("slash-skill-code-review");
  expect(app.shows("slash-command-btw")).toBe(true);
  expect(app.shows("slash-command-review")).toBe(true);
  expect(app.shows("slash-command-usage")).toBe(true);
  expect(app.shows("slash-skill-disabled-skill")).toBe(false);

  // Filtering by skill name narrows and inserts `[$code-review] ` into the composer.
  await clearComposer(app);
  await app.type("composer", "/code-rev");
  await app.waitFor("slash-skill-code-review");
  await app.press("slash-skill-code-review");
  await app.waitFor("composer-prompt-reference-skill-code-review");

  // Running `/usage` calls `get_session_usage_report` with snake_case keys and surfaces totals.
  await app.keyboard.press("mod+a");
  await app.keyboard.press("backspace");
  await app.type("composer", "/usage");
  await app.press("Send");
  await app.waitUntil(() => (sent.get_session_usage_report ?? []).length === 1);
  expect(sent.get_session_usage_report?.[0]).toMatchObject({
    session_id: "session-1",
    workspace_id: "workspace-1",
    workspace_path: "/repo",
  });
  await app.waitFor("Session usage: 1,650 tokens (in 1,200 · out 450)");
  expect(backend.actions()).not.toContain("submit_user_message");
});

test("/usage keeps zero, unreported counts, older summaries and host failures distinct", async () => {
  const backend = createBackend();
  let answer: unknown;
  const sent = withCommands(backend, {
    get_session_usage_report: () => {
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });
  await openSession(app, "NSH skeleton");
  async function check(report: unknown, expected: string) {
    answer = report;
    await app.type("composer", "/usage");
    await app.submit("composer");
    await app.waitFor(expected);
    await app.keyboard.press("escape");
    await app.waitFor("session-usage-dialog", { state: "gone" });
  }
  await check({ tokens: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }, "Session usage: 0 tokens (in 0 · out 0)");
  await check({ tokens: { source: "unavailable", inputTokens: null, outputTokens: null, totalTokens: null } },
    "No token usage has been recorded for this session.");
  await check({ tokens: { inputTokens: null, outputTokens: 12, totalTokens: 109 } },
    "Session usage: 109 tokens (in Unavailable · out 12)");
  await check({ summary: { total_input_tokens: 16, total_output_tokens: 4 } }, "Session usage: 20 tokens (in 16 · out 4)");
  await check({}, "This device returned an unreadable session usage report.");
  await check(new Error("Unknown command: get_session_usage_report"), "Session usage report is unavailable on this host.");
  await check(new Error("Session not found on storage volume"), "Session not found on storage volume");
  expect(sent.get_session_usage_report).toHaveLength(7);
  expect(backend.actions()).not.toContain("submit_user_message");
});

test("/usage in a split pane shows that session's report in Traditional Chinese and keeps the primary draft", async () => {
  const backend = createBackend({ configs: { app: { language: "zh-TW" } } });
  const sent = withCommands(backend, {
    get_session_usage_report: () => ({ sessionId: "session-2", tokens: { totalTokens: 97, inputTokens: 90, outputTokens: 7 } }),
  });
  const app = await open("../App.tsx", { ...DESKTOP, storage: { "openbitfun.nsh.locale.v1": "zh-TW" },
    host: { handlers: backend.handlers } });
  await openSession(app, "NSH skeleton");
  await app.type("composer", "Keep my draft");
  await app.press("id:session-split-toggle");
  await app.waitFor("Port the terminal.");
  await app.type("secondary-composer", "/usage");
  await app.submit("secondary-composer");
  await app.waitFor("會話用量：97 tokens（輸入 90 · 輸出 7）");
  expect(sent.get_session_usage_report).toEqual([{ session_id: "session-2", workspace_id: "workspace-1", workspace_path: "/repo" }]);
  expect(composerValue(app)).toBe("Keep my draft");
  expect(backend.actions()).not.toContain("submit_user_message");
});

test("/usage reads the SSH workspace on the session's owning fleet device from a browser controller", async () => {
  const backend = createBackend({ configs: { app: { language: "zh-CN" } } });
  withCommands(backend, {
    get_session_usage_report: () => ({
      sessionId: "s-b", tokens: { source: "token_usage_records", inputTokens: 1200, outputTokens: 450, totalTokens: 1651,
        cachedTokens: 300, cacheHitRate: 0.25, cacheCoverage: "partial" },
      models: [{ modelId: "usage-model", callCount: 2, totalTokens: 1651 }],
    }),
  });
  const host = fleetObpHost(backend, {
    fleet: { protocol: 1, cursorState: {}, deviceId: "dev-a" },
    navigator: { revision: 1, full: true, removedDeviceIds: [], totals: { running: 0, waiting: 0, unread: 0 }, devices: [
      fleetDeviceRow("dev-a", "Entry", [], { isClientDevice: true }),
      fleetDeviceRow("dev-b", "Owner", [{ workspaceId: "ws-b", name: "Remote", rootPath: "/srv/b",
        kind: "remote_ssh", connectionId: "ssh-b", sshHost: "build-b",
        sessions: [fleetSessionRow("dev-b", "ws-b", "s-b", "Remote session")] }]),
    ] },
  });
  const app = await open("./fixtures/obpApp.tsx", { ...DESKTOP, platform: "web",
    storage: { "openbitfun.nsh.locale.v1": "zh-CN" }, host: { handlers: host.handlers } });
  await app.press("id:sidebar-session-s-b");
  await app.type("composer", "/us");
  await app.press("slash-command-usage");
  await app.waitFor("会话用量：1,651 tokens（输入 1,200 · 输出 450）");
  await app.waitFor("usage-model");
  expect(app.shows("25.0%")).toBe(true);
  expect(app.shows("缓存 Token（部分请求已上报）")).toBe(true);
  expect(host.fleetCalls.filter(call => call.command === "get_session_usage_report")).toEqual([
    { target: "dev-b", command: "get_session_usage_report", args: { request: {
      session_id: "s-b", workspace_id: "ws-b", workspace_path: "/srv/b", remote_connection_id: "ssh-b", remote_ssh_host: "build-b",
    } } },
  ]);
  expect(host.pageHostCalls).toHaveLength(0);
  expect(backend.actions()).not.toContain("submit_user_message");
});

test("@ mention immediately lists workspace files & folders, drills into folders, searches, and attaches chips", async () => {
  const backend = createBackend();
  const baseInvoke = backend.handlers["openbitfun.invoke"];
  const browseCalls: Array<Record<string, unknown>> = [];
  backend.handlers["openbitfun.invoke"] = (data: unknown) => {
    const args = (data ?? {}) as { action?: string; request?: Record<string, unknown> };
    if (args.action === "explorer_get_children") {
      const req = (args.request ?? {}) as Record<string, unknown>;
      browseCalls.push(req);
      if (req.path === "/repo/docs") {
        return {
          ok: true,
          value: [
            { path: "/repo/docs/guide.md", name: "guide.md", isDirectory: false },
          ],
          transport: "dev",
        };
      }
      return {
        ok: true,
        value: [
          { path: "/repo/node_modules", name: "node_modules", isDirectory: true },
          { path: "/repo/.git", name: ".git", isDirectory: true },
          { path: "/repo/docs", name: "docs", isDirectory: true },
          { path: "/repo/README.md", name: "README.md", isDirectory: false },
          { path: "/repo/main.rs", name: "main.rs", isDirectory: false },
        ],
        transport: "dev",
      };
    }
    return baseInvoke(data);
  };

  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });
  await openSession(app, "NSH skeleton");
  await app.waitFor("Message");

  // Bare `@` immediately browses workspace root via `explorer_get_children` and hides noisy dirs.
  await app.type("composer", "Check @");
  await app.waitFor("mention-option-docs");
  expect(app.shows("mention-option-README.md")).toBe(true);
  expect(app.shows("mention-browse-docs")).toBe(true);
  expect(app.shows("mention-option-node_modules")).toBe(false);
  expect(app.shows("mention-option-.git")).toBe(false);

  // Drill into `docs/` folder, see `guide.md`, then navigate back up.
  await app.press("mention-browse-docs");
  await app.waitFor("mention-option-guide.md");
  await app.press("mention-browse-up");
  await app.waitFor("mention-option-README.md");

  // Selecting a folder removes `@` and attaches a styled folder chip (`#dir:docs`).
  await app.press("mention-option-docs");
  await app.waitFor("file-attachment-docs");
  expect(composerValue(app)).toBe("Check ");
  await app.press("Send");
  const submitted = backend.calls.find(c => c.action === "submit_user_message")?.request as Record<string, unknown>;
  expect(submitted?.text).toBe("Check #dir:docs");
});

test("split view keeps TurnJumpRail in both Primary and Secondary panes with unified composer parity", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("turn-jump-rail");

  // Open dual-session split: BOTH Primary and Secondary panes keep TurnJumpRail and share unified controls.
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  await app.waitFor("secondary-turn-jump-rail");
  expect(app.shows("turn-jump-rail")).toBe(true);
  expect(app.shows("secondary-turn-jump-rail")).toBe(true);
  expect(app.shows("id:secondary-session-header")).toBe(true);
  // In split mode, Pane 0 keeps only pane-local actions (no redundant split or middle-anchored right-panel toggle),
  // while the right-edge canvas toggle anchors to the rightmost session pane until AuxPane opens.
  expect(app.shows("id:session-header >> id:session-split-toggle")).toBe(false);
  expect(app.shows("id:session-header >> id:session-tools-toggle")).toBe(false);
  expect(app.shows("id:secondary-session-header >> id:session-split-toggle")).toBe(false);
  expect(app.shows("id:secondary-session-header >> id:session-tools-toggle")).toBe(true);
  expect(app.shows("secondary-thread-actions-trigger")).toBe(true);
  expect(app.shows("session-pane-close-1")).toBe(true);
  expect(app.shows("secondary-composer-plus")).toBe(true);
  expect(app.shows("secondary-agent-picker")).toBe(true);
  expect(app.shows("secondary-bot-capsule-trigger")).toBe(true);
  expect(app.shows("secondary-send-turn")).toBe(true);

  // Picking a model from Secondary updates Secondary's session (`session-2`), not Primary's (`session-1`).
  await app.press("secondary-bot-capsule-trigger");
  await app.waitFor("model-option-cfg-fast");
  await app.press("model-option-cfg-fast");
  await app.waitUntil(() =>
    backend.calls.some(
      call =>
        call.action === "update_session_model" &&
        (call.request as Record<string, unknown>)?.sessionId === "session-2" &&
        (call.request as Record<string, unknown>)?.modelName === "cfg-fast",
    ),
  );
  expect(
    backend.calls.some(
      call =>
        call.action === "update_session_model" &&
        (call.request as Record<string, unknown>)?.sessionId === "session-1",
    ),
  ).toBe(false);

  // Closing split view leaves Primary TurnJumpRail intact.
  await app.press("session-pane-close-1");
  await app.waitFor("id:secondary-session-pane", { state: "gone" });
  expect(app.shows("turn-jump-rail")).toBe(true);
});

test("/btw opens unified right-side ephemeral split pane with workspace context, multi-turn, and TurnJumpRail", async () => {
  const backend = createBackend();
  const btwRequests: Array<Record<string, unknown>> = [];
  const baseInvoke = backend.handlers["openbitfun.invoke"];
  backend.handlers["openbitfun.invoke"] = (data: unknown) => {
    const args = (data ?? {}) as { action?: string; request?: Record<string, unknown> };
    if (args.action === "btw_ask_stream") {
      btwRequests.push(args.request ?? {});
      return { ok: true, value: { ok: true }, transport: "dev" };
    }
    if (args.action === "btw_cancel") {
      return { ok: true, value: { ok: true }, transport: "dev" };
    }
    return baseInvoke(data);
  };

  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });
  await openSession(app, "NSH skeleton");
  await app.waitFor("turn-jump-rail");

  // Trigger /btw with a question -> opens unified side-by-side split pane (NOT a modal),
  // keeps Primary TurnJumpRail visible, and dispatches `btw_ask_stream` with workspace context.
  await app.type("composer", "/btw What does this session do?");
  await app.press("Send");
  await app.waitFor("id:side-question-pane");
  expect(app.shows("turn-jump-rail")).toBe(true);
  expect(app.shows("id:primary-session-pane")).toBe(true);
  expect(app.shows("side-question-compact-sheet")).toBe(false);

  await app.waitUntil(() => btwRequests.length === 1);
  expect(btwRequests[0]).toMatchObject({
    sessionId: "session-1",
    workspaceId: "workspace-1",
    workspacePath: "/repo",
    question: "What does this session do?",
  });
  const firstChildId = String(btwRequests[0]?.childSessionId ?? "");
  expect(firstChildId).toMatch(/^btw_session_/);

  // Stream a reply into the ephemeral split pane.
  await app.host.send("openbitfun.event", {
    event: "agentic://text-chunk",
    payload: { sessionId: firstChildId, text: "It ports the session list to NSH." },
  });
  await app.host.send("openbitfun.event", {
    event: "agentic://dialog-turn-completed",
    payload: { sessionId: firstChildId },
  });
  await app.waitFor("It ports the session list to NSH.");

  // Multi-turn follow-up reuses the same ephemeral child session ID, shares unified SessionComposer
  // controls (+ menu & model selector), forwards an overridden modelId, and activates BTW's TurnJumpRail.
  expect(app.shows("btw-composer-plus")).toBe(true);
  expect(app.shows("btw-bot-capsule-trigger")).toBe(true);
  await app.press("btw-bot-capsule-trigger");
  await app.waitFor("model-option-cfg-fast");
  await app.press("model-option-cfg-fast");
  await app.type("side-question-input", "Any blockers?");
  await app.press("side-question-ask");
  await app.waitUntil(() => btwRequests.length === 2);
  expect(btwRequests[1]?.childSessionId).toBe(firstChildId);
  expect(btwRequests[1]?.modelId).toBe("cfg-fast");
  await app.waitFor("btw-turn-jump-rail");

  // A split session replaces the side pane only after confirmation.
  await app.press("id:session-split-toggle");
  await app.waitFor("Replace side conversation?");
  await app.press("side-question-close-cancel");
  await app.waitFor("btw-turn-jump-rail");
  expect(app.shows("id:secondary-session-pane")).toBe(false);
  await app.press("id:session-split-toggle");
  await app.press("side-question-close-confirm");
  await app.waitFor("id:side-question-pane", { state: "gone" });
  await app.waitFor("id:secondary-session-pane");
  expect(app.shows("turn-jump-rail")).toBe(true);
});

test("image viewers share zoom controls and keep the file view when entering and leaving full screen", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Message");

  // Paste an image and open frameless lightbox -> shared floating bottom toolbar with 25% steps & Copy.
  await app.paste("composer", { uris: ["file:///tmp/shot.png"] });
  await app.waitFor("attachment-preview-attachment-drop-1");
  await app.press("attachment-preview-attachment-drop-1");
  await app.waitFor("image-lightbox-dialog");
  expect(app.shows("image-viewer-toolbar")).toBe(true);
  expect(app.shows("image-zoom-out")).toBe(true);
  expect(app.shows("image-zoom-in")).toBe(true);
  expect(app.shows("image-zoom-percent")).toBe(true);
  expect(app.shows("image-zoom-actual")).toBe(true);
  expect(app.shows("image-lightbox-copy")).toBe(true);
  expect(app.shows("100%")).toBe(true);

  await app.press("image-zoom-in");
  await app.waitFor("125%");
  expect(app.shows("image-zoom-fit")).toBe(true);

  await app.press("image-zoom-out");
  await app.waitFor("100%");
  await app.press("image-zoom-out");
  await app.waitFor("75%");

  await app.press("image-lightbox-close");
  await app.waitFor("image-lightbox-dialog", { state: "gone" });

  // Open Files inspector -> compact explorer rows & clicking an image renders the exact same shared toolbar.
  await app.press("id:session-tools-toggle");
  await app.waitFor("explorer-row-README.md");
  await app.waitFor("explorer-row-logo.png");
  await app.press("explorer-row-logo.png");
  await app.waitFor("image-viewer-toolbar");
  expect(app.shows("image-zoom-in")).toBe(true);
  expect(app.shows("image-zoom-out")).toBe(true);
  expect(app.shows("image-zoom-percent")).toBe(true);
  expect(app.shows("image-lightbox-copy")).toBe(true);
  await app.press("image-zoom-in");
  await app.waitFor("125%");
  await app.press("image-rotate-clockwise");
  await app.press("image-fullscreen");
  await app.waitFor("image-lightbox-dialog");
  await app.waitFor("125%");
  await app.press("image-lightbox-dialog >> image-zoom-in");
  await app.waitFor("150%");
  await app.keyboard.press("escape");
  await app.waitFor("image-lightbox-dialog", { state: "gone" });
  await app.waitFor("150%");
});

test("split pane focus switches on clicking anywhere in either pane, and bottom-docked AuxPane uses wide side-by-side Files layout", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Port the session list.");

  // Open split view: Pane 1 starts focused with its active indicator dot.
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  await app.waitFor("id:secondary-pane-active-indicator");
  expect(app.shows("id:primary-pane-active-indicator")).toBe(false);

  // Clicking Pane 0's header switches the active indicator immediately.
  await app.press("primary-pane-focus");
  await app.waitFor("id:primary-pane-active-indicator");
  expect(app.shows("id:secondary-pane-active-indicator")).toBe(false);

  // Clicking Pane 1's transcript content switches the active indicator back to Pane 1.
  await app.press("Port the terminal.");
  await app.waitFor("id:secondary-pane-active-indicator");
  expect(app.shows("id:primary-pane-active-indicator")).toBe(false);

  // Clicking Pane 0's transcript content switches the active indicator back to Pane 0.
  await app.press("Port the session list.");
  await app.waitFor("id:primary-pane-active-indicator");
  expect(app.shows("id:secondary-pane-active-indicator")).toBe(false);

  // Close split pane, open Files in right AuxPane -> narrow stacked mode (< 600px), then dock to bottom -> wide side-by-side.
  await app.press("session-pane-close-1");
  await app.waitFor("id:secondary-session-pane", { state: "gone" });
  await app.press("id:session-tools-toggle");
  await app.waitFor("explorer-row-README.md");
  await app.press("explorer-row-README.md");
  await app.waitFor("files-stack-back");

  // Dock AuxPane to bottom: width >= 600px switches Files automatically to side-by-side explorer | preview!
  await app.press("aux-dock-toggle");
  await app.waitFor("Resize explorer pane");
  expect(app.shows("files-stack-back")).toBe(false);
  expect(app.shows("explorer-row-README.md")).toBe(true);
});

test("centered split divider swap button exchanges left and right sessions and zh-CN uses 分栏 copy", async () => {
  const { zhCNMessages } = await import("../src/locales/zh-CN");
  expect(zhCNMessages["sessions.splitOpen"]).toContain("分栏");
  expect(zhCNMessages["sessions.splitClose"]).toContain("分栏");
  expect(zhCNMessages["sessions.openInSplit"]).toContain("分栏");
  expect(zhCNMessages["sessions.splitSwap"]).toContain("分栏");

  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Port the session list.");

  // Open split pane: divider swap button stays hidden until the pointer moves near the divider.
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  await app.waitFor("Port the terminal.");
  expect(app.shows("split-divider-swap")).toBe(false);

  // Hovering near the divider reveals the centered swap button.
  await app.hover("id:split-divider-proximity-left");
  await app.waitFor("split-divider-swap");

  // Pressing the divider swap button exchanges Primary and Secondary sessions cleanly without reloading.
  const transcriptReadsBeforeSwap = backend.calls.filter(c => c.action === "get_session_transcript_view").length;
  await app.press("split-divider-swap");
  await app.waitFor("id:primary-session-pane >> text:Port the terminal.");
  await app.waitFor("id:secondary-session-pane >> text:Port the session list.");
  expect(backend.calls.filter(c => c.action === "get_session_transcript_view").length).toBe(transcriptReadsBeforeSwap);
});

test("primary, split, and BTW composers paste text via controlled selection insertion without InputRef.insertText", async () => {
  const backend = createBackend();
  withCommands(backend, {
    btw_ask_stream: () => ({ ok: true }),
    btw_cancel: () => null,
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Message");

  // Primary composer: type + consecutive pastes + CRLF normalization.
  await app.type("composer", "hello ");
  await app.paste("composer", { text: "world" });
  await app.waitUntil(() => composerValue(app) === "hello world");
  await app.paste("composer", { text: "!" });
  await app.waitUntil(() => composerValue(app) === "hello world!");
  await clearComposer(app);
  await app.paste("composer", { text: "line1\r\nline2" });
  await app.waitUntil(() => composerValue(app) === "line1\nline2");

  // Secondary split composer: type + mid-caret paste + consecutive paste.
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  await app.type("secondary-composer", "sec: beta");
  for (let i = 0; i < 4; i += 1) await app.keyboard.press("left");
  await app.paste("secondary-composer", { text: "alpha " });
  await app.waitUntil(() => composerValue(app, "secondary-composer") === "sec: alpha beta");
  await app.paste("secondary-composer", { text: "mid " });
  await app.waitUntil(() => composerValue(app, "secondary-composer") === "sec: alpha mid beta");

  // BTW composer: open via /btw and paste text at the caret.
  await clearComposer(app);
  await app.type("composer", "/btw");
  await app.press("Send");
  await app.waitFor("side-question-sheet");
  await app.type("side-question-input", "btw: tail");
  for (let i = 0; i < 4; i += 1) await app.keyboard.press("left");
  await app.paste("side-question-input", { text: "note " });
  await app.waitUntil(() => composerValue(app, "side-question-input") === "btw: note tail");
});

test("dragging AuxPane header from bottom docks to left or right accurately and preserves bottom zone on diagonal drags", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Port the session list.");

  const readSide = () => {
    const raw = app.storage()["openbitfun.nsh.shell-layout.v1"];
    return raw ? (JSON.parse(raw) as { auxPaneSide?: string }).auxPaneSide : undefined;
  };

  // Open AuxPane on the right, then dock it at the bottom.
  await app.press("id:session-tools-toggle");
  await app.waitFor("aux-split-handle-right");
  await app.press("aux-dock-toggle");
  await app.waitFor("aux-split-handle-bottom");
  await app.waitUntil(() => readSide() === "bottom");

  // Drag from bottom up-left into the left side of the canvas -> must dock on the left, not flip to right on release.
  await app.drag("aux-dock-drag-handle", { x: -450, y: -300 });
  await app.waitFor("aux-split-handle-left");
  expect(app.shows("aux-split-handle-right")).toBe(false);
  expect(app.shows("aux-split-handle-bottom")).toBe(false);
  await app.waitUntil(() => readSide() === "left");

  // Drag diagonally down-right from left header into the bottom drop zone -> must dock at bottom, not flip to right.
  await app.drag("aux-dock-drag-handle", { x: 700, y: 650 });
  await app.waitFor("aux-split-handle-bottom");
  expect(app.shows("aux-split-handle-right")).toBe(false);
  await app.waitUntil(() => readSide() === "bottom");

  // Drag from bottom into the left half of the canvas (past old w * 0.42 threshold) -> still docks on the left.
  await app.drag("aux-dock-drag-handle", { x: -200, y: -300 });
  await app.waitFor("aux-split-handle-left");
  await app.waitUntil(() => readSide() === "left");

  // Dock back to bottom, then drag all the way past the left edge (pageX <= 0) -> still docks on the left.
  await app.press("aux-dock-toggle");
  await app.waitFor("aux-split-handle-bottom");
  await app.drag("aux-dock-drag-handle", { x: -900, y: -300 });
  await app.waitFor("aux-split-handle-left");
  await app.waitUntil(() => readSide() === "left");

  // Dock back to bottom, then drag up-right -> docks on the right.
  await app.press("aux-dock-toggle");
  await app.waitFor("aux-split-handle-bottom");
  await app.drag("aux-dock-drag-handle", { x: 300, y: -300 });
  await app.waitFor("aux-split-handle-right");
  expect(app.shows("aux-split-handle-left")).toBe(false);
  await app.waitUntil(() => readSide() === "right");

  // Drag diagonally down-left from right header into the bottom drop zone -> must dock at bottom, not flip to left.
  await app.drag("aux-dock-drag-handle", { x: -750, y: 650 });
  await app.waitFor("aux-split-handle-bottom");
  expect(app.shows("aux-split-handle-left")).toBe(false);
  await app.waitUntil(() => readSide() === "bottom");
});

test("attached file paths with spaces stay intact as a single user-message chip and open the full path", async () => {
  const fullPath = "/fixtures/Desktop/Screen Recording 2026-11-30 at 16.14.54.mov";
  const fileName = "Screen Recording 2026-11-30 at 16.14.54.mov";
  const fileUri = "file:///fixtures/Desktop/Screen%20Recording%202026-11-30%20at%2016.14.54.mov";
  const readRequests: Record<string, unknown>[] = [];
  const backend = createBackend();
  withCommands(backend, {
    get_file_metadata: req => ({ size: 128, modifiedMs: 1700000000000, path: req.filePath }),
    read_file_content: req => {
      readRequests.push(req);
      return "";
    },
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Message");

  // Paste/drop a file URI whose path contains spaces, then submit with user prose.
  await app.paste("composer", { uris: [fileUri] });
  await app.type("composer", "Check this recording");
  await app.press("Send");

  const submitted = backend.calls.find(c => c.action === "submit_user_message")?.request as Record<string, unknown>;
  expect(submitted?.text).toBe(`Check this recording #file:"${fullPath}"`);

  // Transcript renders one chip with the full filename and does not leak trailing words into the bubble text.
  await app.waitFor(`user-file-ref-${fileName}`);
  expect(app.shows("user-file-ref-Screen")).toBe(false);
  expect(app.texts()).not.toContain("Recording 2026-11-30 at 16.14.54.mov");

  // Clicking the chip requests the full path instead of the truncated prefix before the first space.
  await app.press(`user-file-ref-${fileName}`);
  await app.waitUntil(() => readRequests.length > 0);
  expect(readRequests[0]?.filePath).toBe(fullPath);
});

test("split + right sidebar keeps 44px 2-line headers aligned, pins the inspector toggle to the top-right corner, and degrades to a sheet on constrained viewports", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });

  await openSession(app, "NSH skeleton");
  await app.waitFor("Port the session list.");

  // Record the top-right canvas coordinate of the right-panel toggle before opening Split or AuxPane.
  const toggleSingleX = app.layout("id:session-tools-toggle")!.x;

  // Open dual split: Pane 0 drops layout toggles; right-panel toggle stays pinned at the top-right corner (Pane 1).
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  expect(app.shows("id:session-header >> id:session-split-toggle")).toBe(false);
  expect(app.shows("id:session-header >> id:session-tools-toggle")).toBe(false);
  expect(app.shows("id:secondary-session-header >> id:session-tools-toggle")).toBe(true);
  expect(Math.abs(app.layout("id:session-tools-toggle")!.x - toggleSingleX)).toBeLessThanOrEqual(2);

  // Open right AuxPane at 1440px -> 4 columns coexist cleanly; toggle stays pinned in AuxPane at the exact same x!
  await app.press("id:session-tools-toggle");
  await app.waitFor("aux-split-handle-right");
  expect(app.shows("id:session-header >> id:session-tools-toggle")).toBe(false);
  expect(app.shows("id:secondary-session-header >> id:session-tools-toggle")).toBe(false);
  expect(app.shows("id:aux-pane-header >> id:session-tools-toggle")).toBe(true);
  expect(Math.abs(app.layout("id:session-tools-toggle")!.x - toggleSingleX)).toBeLessThanOrEqual(2);

  // All 3 canvas headers align on a 44px top rail; stacked meta sits below the title on both panes.
  const h0 = app.layout("id:session-header")!;
  const h1 = app.layout("id:secondary-session-header")!;
  const hAux = app.layout("id:aux-pane-header")!;
  expect(h0.height).toBe(44);
  expect(h1.height).toBe(44);
  expect(hAux.height).toBe(44);
  expect(h0.y).toBe(h1.y);
  expect(h0.y).toBe(hAux.y);

  const t0 = app.layout("id:session-title")!;
  const m0 = app.layout("id:session-header-meta")!;
  const t1 = app.layout("id:secondary-session-title")!;
  const m1 = app.layout("id:secondary-session-header-meta")!;
  expect(m0.y).toBeGreaterThan(t0.y);
  expect(m1.y).toBeGreaterThan(t1.y);
  expect(t0.y).toBe(t1.y);
  expect(m0.y).toBe(m1.y);

  // Active focus bar spans the full pane header width and aligns flush with the neighboring header's bottom hairline.
  const focusBar = app.layout("id:secondary-pane-active-indicator")!;
  expect(Math.abs(focusBar.width - h1.width)).toBeLessThanOrEqual(2);
  expect(focusBar.y + focusBar.height).toBe(h1.y + h1.height);
  expect(focusBar.y + focusBar.height).toBe(h0.y + h0.height);

  // Constrained 1240px laptop viewport with docked sidebar + split -> AuxPane degrades to sheet so panes stay wide!
  await app.setViewport(1240, 800);
  await app.waitFor("aux-pane-sheet");
  expect(app.layout("id:primary-session-pane")!.width).toBeGreaterThanOrEqual(420);
  expect(app.layout("id:secondary-session-pane")!.width).toBeGreaterThanOrEqual(420);

  // Folding the left sidebar reclaims horizontal space -> AuxPane seamlessly docks side-by-side again!
  await app.press("toggle-drawer");
  await app.waitFor("aux-split-handle-right");
  expect(app.shows("aux-pane-sheet")).toBe(false);
  expect(app.layout("id:primary-session-pane")!.width).toBeGreaterThanOrEqual(360);
  expect(app.layout("id:secondary-session-pane")!.width).toBeGreaterThanOrEqual(360);
});

test("split header deduplicates healthy local client device name but reveals both devices when comparing across fleet peers", async () => {
  const backend = createBackend();
  const sLocal1 = fleetSessionRow("dev-a", "ws-a", "s-a1", "Local refactor");
  const sLocal2 = fleetSessionRow("dev-a", "ws-a", "s-a2", "Local tests");
  const sRemote = fleetSessionRow("dev-b", "ws-b", "s-b1", "Remote build");
  const host = fleetObpHost(backend, {
    fleet: { protocol: 1, cursorState: {}, deviceId: "dev-a" },
    navigator: {
      revision: 1,
      full: true,
      devices: [
        fleetDeviceRow(
          "dev-a",
          "MacBook",
          [{ workspaceId: "ws-a", name: "OpenBitFun", rootPath: "/repo", isHostCurrent: true, sessions: [sLocal1, sLocal2] }],
          { isClientDevice: true },
        ),
        fleetDeviceRow(
          "dev-b",
          "UBUNTU",
          [{ workspaceId: "ws-b", name: "OpenBitFun", rootPath: "/home/u/repo", sessions: [sRemote] }],
          { hostKind: "cli", state: "online" },
        ),
      ],
      removedDeviceIds: [],
      totals: { running: 0, waiting: 0, unread: 0 },
    },
  });
  const app = await open("./fixtures/obpApp.tsx", { ...DESKTOP, host: { handlers: host.handlers } });
  await app.waitFor("id:sidebar-session-s-a1");
  await app.press("id:sidebar-session-s-a1");
  await app.waitFor("id:session-header >> text:Local refactor");

  // Open split with another local session on the same device: redundant local device name stays hidden on Line 2.
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-header");
  expect(app.shows("id:session-header >> text:MacBook")).toBe(false);
  expect(app.shows("id:secondary-session-header >> text:MacBook")).toBe(false);
  expect(app.shows("id:session-header >> text:OpenBitFun")).toBe(true);
  expect(app.shows("id:secondary-session-header >> text:OpenBitFun")).toBe(true);

  // Switch the focused secondary pane to the remote UBUNTU session -> BOTH panes now label their device clearly!
  await app.press("id:sidebar-session-s-b1");
  await app.waitFor("id:secondary-session-header >> text:Remote build");
  expect(app.shows("id:session-header >> text:MacBook")).toBe(true);
  expect(app.shows("id:secondary-session-header >> text:UBUNTU")).toBe(true);
});

test("AuxPane decouples from Pane 0 in split view: binds to focused pane, routes Files/Git to peer device, preserves across swap, and switches via header scope chip", async () => {
  const backend = createBackend();
  const isRemoteReq = (req: Record<string, unknown>) =>
    req.workspaceId === "ws-b" ||
    String(req.path ?? req.repositoryPath ?? "").startsWith("/home/u/remote-repo");

  withCommands(backend, {
    explorer_get_children: req =>
      isRemoteReq(req)
        ? [{ name: "ubuntu-only.rs", path: "/home/u/remote-repo/ubuntu-only.rs", isDirectory: false, size: 64 }]
        : [{ name: "local-only.ts", path: "/repo/local-only.ts", isDirectory: false, size: 64 }],
    get_file_tree: req =>
      isRemoteReq(req)
        ? [{ name: "ubuntu-only.rs", path: "/home/u/remote-repo/ubuntu-only.rs", isDirectory: false, size: 64 }]
        : [{ name: "local-only.ts", path: "/repo/local-only.ts", isDirectory: false, size: 64 }],
    git_is_repository: () => true,
    git_get_repository_trust: req => ({
      state: "trusted",
      repositoryPath: String(req.repositoryPath ?? "/repo"),
      detail: null,
      manualCommand: null,
    }),
    git_get_status: req => ({
      staged: [],
      unstaged: [],
      untracked: [],
      conflicts: [],
      current_branch: isRemoteReq(req) ? "ubuntu-main" : "mac-main",
      ahead: 0,
      behind: 0,
    }),
    git_get_branches: req => [
      { name: isRemoteReq(req) ? "ubuntu-main" : "mac-main", current: true, remote: false },
    ],
    git_get_commits: () => [],
    git_list_worktrees: () => [],
  });

  const sLocal = fleetSessionRow("dev-a", "ws-a", "s-a1", "Local refactor");
  const sRemote = fleetSessionRow("dev-b", "ws-b", "s-b1", "Remote build");
  const host = fleetObpHost(backend, {
    fleet: { protocol: 1, cursorState: {}, deviceId: "dev-a" },
    navigator: {
      revision: 1,
      full: true,
      devices: [
        fleetDeviceRow(
          "dev-a",
          "MacBook",
          [{ workspaceId: "ws-a", name: "OpenBitFun", rootPath: "/repo", isHostCurrent: true, sessions: [sLocal] }],
          { isClientDevice: true },
        ),
        fleetDeviceRow(
          "dev-b",
          "UBUNTU",
          [{ workspaceId: "ws-b", name: "RemoteRepo", rootPath: "/home/u/remote-repo", sessions: [sRemote] }],
          { hostKind: "cli", state: "online" },
        ),
      ],
      removedDeviceIds: [],
      totals: { running: 0, waiting: 0, unread: 0 },
    },
  });

  const app = await open("./fixtures/obpApp.tsx", { ...DESKTOP, host: { handlers: host.handlers } });
  await app.waitFor("id:sidebar-session-s-a1");
  await app.press("id:sidebar-session-s-a1");
  await app.waitFor("id:session-header >> text:Local refactor");

  // Open split view and load the remote UBUNTU session into Pane 1 (Pane 1 is focused).
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-header");
  await app.press("id:sidebar-session-s-b1");
  await app.waitFor("id:secondary-session-header >> text:Remote build");
  await app.waitFor("id:secondary-pane-active-indicator");

  // Open AuxPane while Pane 1 is focused -> binds to Pane 1 (UBUNTU / RemoteRepo) and fetches its files!
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-scope-switcher");
  await app.waitFor("explorer-row-ubuntu-only.rs");
  expect(app.shows("id:aux-scope-switcher >> text:UBUNTU · RemoteRepo")).toBe(true);
  expect(
    host.fleetCalls.some(c => c.target === "dev-b" && c.command === "explorer_get_children"),
  ).toBe(true);

  // Casually focusing Pane 0 does NOT disrupt the pinned AuxPane files!
  await app.press("primary-pane-focus");
  await app.waitFor("id:primary-pane-active-indicator");
  expect(app.shows("explorer-row-ubuntu-only.rs")).toBe(true);
  expect(app.shows("id:aux-scope-switcher >> text:UBUNTU · RemoteRepo")).toBe(true);

  // Switch AuxPane ownership via the header scope switcher chip to Pane 0 (MacBook / OpenBitFun).
  await app.press("id:aux-scope-switcher");
  await app.waitFor("aux-scope-pane-0");
  await app.press("aux-scope-pane-0");
  await app.waitFor("explorer-row-local-only.ts");
  expect(app.shows("id:aux-scope-switcher >> text:MacBook · OpenBitFun")).toBe(true);

  // Switch AuxPane tab to Changes (Git): reads MacBook branch, then flips to UBUNTU branch via scope chip!
  await openSessionToolTab(app, "git");
  await app.waitFor("text:mac-main");
  await app.press("id:aux-scope-switcher");
  await app.waitFor("aux-scope-pane-1");
  await app.press("aux-scope-pane-1");
  await app.waitFor("text:ubuntu-main");
  expect(
    host.fleetCalls.some(c => c.target === "dev-b" && c.command === "git_get_status"),
  ).toBe(true);

  // Swapping split panes preserves the underlying workspace/device pinned in AuxPane (UBUNTU · RemoteRepo stays pinned).
  await app.hover("id:split-divider-proximity-left");
  await app.press("split-divider-swap");
  await app.waitFor("id:session-header >> text:Remote build");
  await app.waitFor("id:secondary-session-header >> text:Local refactor");
  expect(app.shows("id:aux-scope-switcher >> text:UBUNTU · RemoteRepo")).toBe(true);
  expect(app.shows("text:ubuntu-main")).toBe(true);

  // Focus Pane 0 (now UBUNTU · RemoteRepo), switch AuxPane to Pane 1 (now MacBook · OpenBitFun),
  // close AuxPane, then reopen via top-right toggle on Pane 1 -> Pane 0 stays focused (no focus hijack!)
  // and AuxPane opens directly on the focused Pane 0 (UBUNTU · RemoteRepo)!
  await app.press("primary-pane-focus");
  await app.waitFor("id:primary-pane-active-indicator");
  await app.press("id:aux-scope-switcher");
  await app.waitFor("aux-scope-pane-1");
  await app.press("aux-scope-pane-1");
  await app.waitFor("text:mac-main");
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-pane-header", { state: "gone" });
  expect(app.shows("id:primary-pane-active-indicator")).toBe(true);
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-scope-switcher >> text:UBUNTU · RemoteRepo");
  expect(app.shows("id:primary-pane-active-indicator")).toBe(true);
  await app.waitFor("text:ubuntu-main");
});

test("same-workspace split hides AuxPane scope switcher on Files and shows it on Whiteboard", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });
  await openSession(app, "NSH skeleton");
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-header");

  // Both panes share the same workspace: Files hides the scope switcher (no redundant chip).
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-pane-header");
  expect(app.shows("id:aux-scope-switcher")).toBe(false);

  // Whiteboard is session-scoped: the scope switcher appears to pick between the two sessions.
  await openSessionToolTab(app, "whiteboard");
  await app.waitFor("id:aux-scope-switcher");
});

test("non-fleet cross-workspace split resolves real session titles in Pane 1 header and AuxPane scope menu", async () => {
  const backend = createBackend({
    openedWorkspaces: [
      { id: "ws-openbitfun", name: "OpenBitFun", rootPath: "/repo", workspaceKind: "local" },
      { id: "ws-notes", name: "Personal Notes", rootPath: "/notes", workspaceKind: "local" },
    ],
    sessions: [
      { sessionId: "s-main-1", sessionName: "Daily AI digest", workspaceId: "ws-openbitfun", lastUpdated: 1763024000000 },
      { sessionId: "s-notes-1", sessionName: "Weekly reading notes", workspaceId: "ws-notes", lastUpdated: 1763020000000 },
    ],
  });
  const app = await open("../App.tsx", { ...DESKTOP, host: { handlers: backend.handlers } });
  await app.waitFor("id:sidebar-session-s-main-1");
  await app.press("id:sidebar-session-s-main-1");
  await app.waitFor("id:session-header >> text:Daily AI digest");

  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-header");
  await app.waitFor("id:sidebar-session-s-notes-1");
  await app.press("id:sidebar-session-s-notes-1");

  // Pane 1 must resolve the human title from loaded sidebar workspace pages, never the raw session ID.
  await app.waitFor("id:secondary-session-header >> text:Weekly reading notes");
  expect(app.shows("id:secondary-session-header >> text:s-notes-1")).toBe(false);

  // AuxPane binds to focused Pane 1 ("Personal Notes") and shows the real session title in its scope dropdown.
  await app.press("id:session-tools-toggle");
  await app.waitFor("id:aux-scope-switcher >> text:Personal Notes");
  await app.press("id:aux-scope-switcher");
  await app.waitFor("aux-scope-pane-1 >> text:Weekly reading notes");
  expect(app.shows("aux-scope-pane-1 >> text:s-notes-1")).toBe(false);
});

test("opening split view starts both sessions at equal widths even after a prior drag or legacy persisted ratio", async () => {
  const backend = createBackend();
  const app = await open("../App.tsx", {
    ...DESKTOP,
    storage: {
      "openbitfun.nsh.shell-layout.v1": JSON.stringify({
        navWidth: 320,
        sessionSplitRatio: 0.72,
      }),
    },
    host: { handlers: backend.handlers },
  });
  await openSession(app, "NSH skeleton");

  // Legacy shell-layout document is read tolerantly (other fields preserved) while opening split starts 50/50.
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  const initial0 = app.layout("id:primary-session-pane")!;
  const initial1 = app.layout("id:secondary-session-pane")!;
  expect(Math.abs(initial0.width - initial1.width)).toBeLessThanOrEqual(2);

  // Manual dragging during an open split session still resizes panes as requested.
  await app.drag("session-split-handle", { x: 180 });
  const dragged0 = app.layout("id:primary-session-pane")!;
  const dragged1 = app.layout("id:secondary-session-pane")!;
  expect(dragged0.width - dragged1.width).toBeGreaterThan(100);

  // Closing and reopening split view resets both sessions back to equal widths.
  await app.press("session-pane-close-1");
  await app.waitFor("id:secondary-session-pane", { state: "gone" });
  await app.press("id:session-split-toggle");
  await app.waitFor("id:secondary-session-pane");
  const reopened0 = app.layout("id:primary-session-pane")!;
  const reopened1 = app.layout("id:secondary-session-pane")!;
  expect(Math.abs(reopened0.width - reopened1.width)).toBeLessThanOrEqual(2);
});
