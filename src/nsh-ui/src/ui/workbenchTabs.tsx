import { computed, effect, Scroll, signal, untracked, View, type Point, type ScrollRef, type Size } from "nsh";
import { sizeToken, UiTheme } from "../../../../design-system/packages/nsh-ui/src/appearance";
import { DocumentTabs } from "../../../../design-system/packages/nsh-ui/src/navigation";
import { accountStatus } from "../homeStore";
import { tr, type MessageKey } from "../i18n";
import {
  activeScene, activeSession, activeSessionDevice, activeSessionId, activeWorkspaceId, closeSessionView,
  libraryTab, navigateScene, selectSession, type LibraryTab, type SceneId,
} from "../state";
import { componentAppearance, designControlColors, palette, radii, space } from "../theme";
import { Icon, type IconName } from "./icons";
import { motionReduced, SelectionCapsule, type CapsuleFrame } from "./motion";
import { ContextMenuOverlay, type DropdownMenuItem } from "./overlays";
import { IconButton } from "./primitives";

type WorkbenchTarget = { pinned?: boolean } & (
  | { id: string; scene: "sessions"; sessionId: string; deviceId: string; workspaceId?: string; title: string }
  | { id: string; scene: "library"; section: LibraryTab }
  | { id: string; scene: Exclude<SceneId, "sessions" | "library">; titleKey: MessageKey }
);

const sceneLabels: Partial<Record<SceneId, MessageKey>> = {
  overview: "nav.overview",
  "task-board": "nav.taskBoard",
  openbitfun: "nav.superAgent",
  settings: "nav.settings",
  files: "tools.files",
  git: "tools.changes",
  terminal: "tools.terminal",
  browser: "tools.browser",
};

const sceneIcons: Partial<Record<SceneId, IconName>> = {
  overview: "home",
  "task-board": "clock",
  openbitfun: "sparkles",
  settings: "settings",
  files: "folder",
  git: "git-branch",
  terminal: "terminal",
  browser: "globe",
  sessions: "message-circle",
  library: "package",
};

const libraryIcons: Record<LibraryTab, IconName> = {
  assistants: "bot",
  agents: "cpu",
  skills: "sparkles",
  spaces: "layout-grid",
  routines: "clock",
};

const tabs = signal<readonly WorkbenchTarget[]>([]);
export const workbenchTabCount = computed(() => tabs().length);

const currentTarget = computed((): WorkbenchTarget | null => {
  const scene = activeScene();
  if (scene === "sessions") {
    const sessionId = activeSessionId();
    if (!sessionId) return null;
    const deviceId = activeSessionDevice();
    return { id: `workbench-session-${deviceId}/${sessionId}`, scene, sessionId, deviceId,
      workspaceId: activeSession()?.workspaceId || activeWorkspaceId() || undefined,
      title: activeSession()?.sessionName || "" };
  }
  if (scene === "library") {
    const section = libraryTab();
    return { id: `workbench-library-${section}`, scene, section };
  }
  const titleKey = sceneLabels[scene];
  return titleKey ? { id: `workbench-scene-${scene}`, scene, titleKey } : null;
});

export function trackWorkbenchTabs(
  enabled: () => boolean,
  options: { includeSettings?: () => boolean } = {},
): void {
  let previousAccount: string | null = null;
  effect(() => {
    const account = accountStatus()?.userId ?? null;
    const raw = enabled() ? currentTarget() : null;
    const current = raw && raw.scene === "settings" && options.includeSettings && !options.includeSettings()
      ? null
      : raw;
    untracked(() => {
      if (previousAccount && account !== previousAccount) tabs.set([]);
      previousAccount = account;
      if (!current) return;
      const open = tabs();
      const existing = open.find(tab =>
        tab.id === current.id || (current.scene === "library" && tab.scene === "library"),
      );
      if (!existing) {
        tabs.set([...open, current]);
      } else if (current.scene === "library" && existing.scene === "library") {
        if (current.section !== existing.section || current.id !== existing.id) {
          tabs.set(open.map(tab => tab.id === existing.id ? { ...current, pinned: tab.pinned } : tab));
        }
      } else if (current.scene === "sessions" && existing.scene === "sessions"
        && (current.title && current.title !== existing.title || current.workspaceId !== existing.workspaceId)) {
        tabs.set(open.map(tab => tab.id === current.id
          ? { ...current, pinned: tab.pinned, title: current.title || existing.title } : tab));
      }
    });
  });
}

function titleOf(target: WorkbenchTarget): string {
  if (target.scene === "sessions") return target.title || tr("nav.newSession");
  if (target.scene === "library") return tr(`library.${target.section}`);
  return tr(target.titleKey);
}

function iconOf(target: WorkbenchTarget): IconName {
  if (target.scene === "library") return libraryIcons[target.section];
  return sceneIcons[target.scene] ?? "message-circle";
}

function activate(tab: WorkbenchTarget, after?: () => void): void {
  navigateScene(tab.scene, () => {
    if (tab.scene === "sessions") selectSession(tab.sessionId, tab.deviceId, tab.workspaceId);
    if (tab.scene === "library") libraryTab.set(tab.section);
    after?.();
  });
}

function dismiss(id: string): void {
  const open = tabs();
  const index = open.findIndex(tab => tab.id === id);
  if (index < 0) return;
  const remove = () => tabs.update(current => current.filter(tab => tab.id !== id));
  if (currentTarget()?.id !== id) {
    remove();
    return;
  }
  const next = open[index + 1] ?? open[index - 1];
  if (next) activate(next, remove);
  else navigateScene("sessions", () => { closeSessionView(); remove(); });
}

function dismissOthers(id: string): void {
  const target = tabs().find(tab => tab.id === id);
  if (!target) return;
  const keep = () => tabs.update(current => current.filter(tab => tab.id === id || tab.pinned));
  if (currentTarget()?.id === id) {
    keep();
  } else {
    activate(target, keep);
  }
}

function togglePin(id: string): void {
  tabs.update(open => open.map(tab => tab.id === id ? { ...tab, pinned: !tab.pinned } : tab)
    .sort((left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned))));
}

function tabMenuItems(target?: WorkbenchTarget): DropdownMenuItem[] {
  if (!target) return [];
  const items: DropdownMenuItem[] = [
    { id: "pin-tab", label: tr(target.pinned ? "workbench.unpinTab" : "workbench.pinTab"),
      icon: "pin", accessibilityLabel: "workbench-pin-tab", onSelect: () => togglePin(target.id) },
    { id: "close-tab", label: tr("common.close"), icon: "close", accessibilityLabel: "workbench-close-tab",
      onSelect: () => dismiss(target.id) },
  ];
  if (tabs().some(tab => tab.id !== target.id && !tab.pinned)) {
    items.push({
      id: "close-other-tabs",
      label: tr("files.closeOtherTabs"),
      accessibilityLabel: "workbench-close-other-tabs",
      separator: true,
      onSelect: () => dismissOthers(target.id),
    });
  }
  return items;
}

export function closeActiveWorkbenchTab(): void {
  const id = currentTarget()?.id;
  if (id) dismiss(id);
}

export function moveWorkbenchSelection(delta: number): void {
  const open = tabs();
  if (open.length < 2) return;
  const index = open.findIndex(tab => tab.id === currentTarget()?.id);
  const next = open[(Math.max(0, index) + delta + open.length) % open.length];
  if (next) activate(next);
}

export function WorkbenchTabs(props: { onNewSession?: () => void } = {}) {
  const menu = signal<{ id: string; position: Point } | null>(null);
  const menuTab = computed(() => tabs().find(tab => tab.id === menu()?.id));
  const hovered = signal(false);
  const viewport = signal<Size>({ width: 0, height: 0 });
  const contentWidth = signal(0);
  const scrollOffset = signal(0);
  const scrollLimit = computed(() => Math.max(0, contentWidth() - viewport().width));
  const scrollPosition = computed(() => Math.max(0, Math.min(scrollOffset(), scrollLimit())));
  const arrowSize = computed(() => Math.min(sizeToken("control.tabGroup.itemHeightSm", componentAppearance()),
    viewport().height, viewport().width / 2));
  let scrollRef: ScrollRef | null = null;
  const scrollByPage = (direction: number) => {
    const step = Math.max(arrowSize(), viewport().width - arrowSize() * 2);
    const x = Math.max(0, Math.min(scrollLimit(), scrollPosition() + direction * step));
    scrollRef?.scrollTo({ x, animated: !motionReduced() });
  };
  const scrollButton = (side: "left" | "right") => {
    const left = side === "left";
    const label = () => tr(left ? "workbench.scrollLeft" : "workbench.scrollRight");
    return <If when={hovered() && arrowSize() > 0 && (left ? scrollPosition() : scrollLimit() - scrollPosition()) > 1}>
      <IconButton icon={left ? "chevron-left" : "chevron-right"} boxSize={arrowSize()} shape="circle"
        iconSize={space.lg} iconColor={palette().text}
        style={{ position: "absolute", top: (viewport().height - arrowSize()) / 2,
          left: left ? 0 : viewport().width - arrowSize(), zIndex: 1, backgroundColor: palette().surfaceTertiary }}
        testID={`workbench-scroll-${side}`} accessibilityLabel={label()} tooltip={label()}
        onPress={() => scrollByPage(left ? -1 : 1)} />
    </If>;
  };
  const frames = signal<Record<string, CapsuleFrame>>({});
  const recordFrame = (id: string, frame: CapsuleFrame) => {
    const old = frames()[id];
    if (old && old.x === frame.x && old.y === frame.y && old.width === frame.width && old.height === frame.height) return;
    frames.update(current => ({ ...current, [id]: frame }));
  };
  const activeTabId = () => currentTarget()?.id ?? "";
  return <UiTheme.Provider value={componentAppearance()}>
    <View
      testID="workbench-tabs"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      style={{
        position: "relative",
        flex: 1,
        minWidth: 0,
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "stretch",
        gap: space.xs,
      }}
    >
      <Scroll testID="workbench-tab-scroll" horizontal smoothWheel scrollbar={false}
        ref={node => { scrollRef = node; }}
        onLayout={event => viewport.set(event.bounds.size)}
        onScroll={event => scrollOffset.set(event.offset.x)}
        style={{ minWidth: 0, flexShrink: 1, alignSelf: "stretch" }}
        contentStyle={{ flexDirection: "row", alignItems: "center" }}>
        <View onLayout={event => contentWidth.set(event.bounds.size.width)}
          style={{ flexDirection: "row", flexShrink: 0, paddingHorizontal: space.xs }}>
          <DocumentTabs label={tr("workbench.tabs")}
            items={tabs().map(target => {
              const active = target.id === currentTarget()?.id;
              return {
                id: target.id,
                label: titleOf(target),
                labelTestID: target.scene === "sessions" && active ? "session-title" : undefined,
                leading: <Icon name={iconOf(target)} size={13} color={active ? palette().text : palette().textMuted} />,
                trailing: target.pinned ? <Icon name="pin" size={11} color={palette().textMuted} /> : undefined,
                closeLabel: tr("workbench.closeTab", { title: titleOf(target) }),
              };
            })}
            activeId={currentTarget()?.id ?? null}
            selectionIndicator={{
              ready: () => Boolean(activeTabId() && frames()[activeTabId()]),
              recordFrame,
              view: <SelectionCapsule value={activeTabId} frames={frames} style={() => ({
                borderRadius: radii.pill,
                borderCurve: "continuous",
                backgroundColor: designControlColors()?.rowSelection ?? palette().chromeActive,
              })} />,
            }}
            onSelect={id => {
              const target = tabs().find(tab => tab.id === id);
              if (target && currentTarget()?.id !== id) activate(target);
            }}
            onClose={dismiss}
            onContextMenu={(id, position) => menu.set({ id, position })}
          />
        </View>
      </Scroll>
      {scrollButton("left")}
      {scrollButton("right")}
      <If when={Boolean(props.onNewSession)}>
        <IconButton
          icon="plus"
          size="xs"
          boxSize={26}
          iconSize={13}
          shape="circle"
          testID="workbench-new-tab"
          accessibilityLabel={tr("nav.newSession")}
          tooltip={tr("nav.newSession")}
          style={{ borderRadius: radii.pill, flexShrink: 0 }}
          onPress={() => props.onNewSession?.()}
        />
      </If>
    </View>
    <ContextMenuOverlay open={Boolean(menuTab())} position={menu()?.position ?? null}
      items={tabMenuItems(menuTab())} onClose={() => menu.set(null)} />
  </UiTheme.Provider>;
}
