import { Animated, cleanup, computed, createAnimatedValue, effect, platform, Scroll, signal, Text, untracked, View, windowSize, type AnimatedNode, type CompositeAnimation, type InputRef, type ScrollRef, type ViewRef, type ViewStyle } from "nsh";
import { Dialog } from "nsh/base";
import { formatPlural } from "../format";
import { designTokens } from "../generated/designTokens";
import {
  closeGlobalSearch, effectiveSearchScope, refreshGlobalSearch, searchActionPrefix, searchBusy, searchItems,
  searchNotice, searchOrigin, searchQuery, searchText, searchWorkspaceItems, setSearchQuery, setSearchScope,
  type SearchItem, type SearchScope,
} from "../globalSearchStore";
import { localizeHostError, tr, type MessageKey } from "../i18n";
import { activeWorkspaceId, deviceContext } from "../state";
import { compactLayout, controlHeight, designControlColors, palette, radii, space, textSize, textStyle } from "../theme";
import { ActionCard } from "./ActionCard";
import { Icon, type IconName } from "./icons";
import {
  MOTION_DURATION,
  MOTION_EASE_DRAWER_BEZIER,
  MOTION_EASE_STANDARD_BEZIER,
  REDUCED_MOTION_FADE_MS,
  isHeadlessMotionSync,
  motionDuration,
  motionReduced,
  pressTransition,
  Spinner,
} from "./motion";
import { FloatingNotice, registerEscapeDismiss, ToastHost } from "./overlays";
import { Button, focusRingStyle, IconButton, KbdHint, SearchField } from "./primitives";
import { TabGroup } from "./TabGroup";
import { bindPickerNavigation } from "./pickerNavigation";
import { Toolbar } from "./Toolbar";

const metrics = designTokens.metrics.searchDialog;
const groups = [
  { kind: "command", title: "search.commands", icon: "command" },
  { kind: "capability", title: "search.features", icon: "sparkles" },
  { kind: "setting", title: "search.settings", icon: "settings" },
  { kind: "session", title: "search.sessions", icon: "message-circle" },
  { kind: "message", title: "search.messages", icon: "message-circle" },
  { kind: "file", title: "search.files", icon: "file-text" },
  { kind: "workspace", title: "search.workspaces", icon: "folder" },
  { kind: "assistant", title: "search.assistants", icon: "bot" },
] as const satisfies ReadonlyArray<{ kind: SearchItem["kind"]; title: MessageKey; icon: IconName }>;
const scopes = [["all", "search.scopeAll"], ["actions", "search.scopeActions"], ["content", "search.scopeContent"]] as const;
const frequentCommands = [
  "command:new-session", "command:browser", "command:terminal",
  "command:open-project", "command:new-project", "command:files",
] as const;
const actionColors = {
  "command:new-session": "searchNewSession",
  "command:browser": "searchOpenBrowser",
  "command:terminal": "searchOpenTerminal",
  "command:open-project": "searchOpenProject",
  "command:new-project": "searchNewProject",
  "command:files": "searchOpenFiles",
} as const;
const cardGroups = new Set<SearchItem["kind"]>(["command", "workspace", "assistant", "setting", "capability"]);

function actionColor(item: SearchItem): string | undefined {
  const key = actionColors[item.id as keyof typeof actionColors];
  return key ? designControlColors()?.[key] : undefined;
}
type EntityKind = "workspace" | "assistant";
/** How many workspaces or assistants the overview lists before "show all". */
const PREVIEW_ROWS = 3;
/** Rows keep their own inner padding, so the list sits this far in to line icons up with the field's. */
const ROW_PAD = space.md;

const summary = (count: number) => formatPlural(count, "format.resultOne", "format.resultOther");

/**
 * One result: a quiet icon, the label, and its detail on the same line (or
 * under it, for message excerpts). Selection and hover only tint the row.
 */
function SearchRow(props: {
  item: SearchItem;
  icon: IconName;
  selected: boolean;
  stacked?: boolean;
  testID: string;
  onPress: () => void;
  onHover: () => void;
  viewRef: (node: ViewRef | null) => void;
}) {
  const selection = () => designControlColors()?.rowSelection ?? palette().panelHover;
  const detail = () => props.item.detail;
  return (
    <View ref={props.viewRef} role="option" testID={props.testID} accessibilityLabel={props.item.label}
      accessibilityDescription={detail() || undefined} accessibilityState={{ selected: props.selected }}
      onPress={props.onPress} onMouseEnter={props.onHover}
      style={{
        flexDirection: "row", alignItems: props.stacked && detail() ? "flex-start" : "center", gap: space.md,
        minWidth: 0, minHeight: controlHeight.md, paddingHorizontal: ROW_PAD, paddingVertical: space.sm,
        borderRadius: radii.md, borderCurve: "continuous",
        backgroundColor: props.selected ? selection() : "transparent", cursor: "pointer", ...pressTransition(),
      }}
      hoverStyle={{ backgroundColor: selection() }} focusVisibleStyle={focusRingStyle()}>
      <View style={{ width: 16, height: textSize(20), flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
        <Icon name={props.icon} size={15} color={props.selected ? palette().text : palette().textMuted} />
      </View>
      <If when={props.stacked && detail()} else={
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: space.sm }}>
          <Text style={{ ...textStyle("body"), flexShrink: 0, maxWidth: detail() ? "62%" : "100%",
            numberOfLines: 1, textOverflow: "ellipsis" }}>{props.item.label}</Text>
          <If when={detail()}>
            {text => <Text style={{ ...textStyle("caption", { color: palette().textMuted }), flex: 1, minWidth: 0,
              numberOfLines: 1, textOverflow: "ellipsis" }}>{text()}</Text>}
          </If>
        </View>
      }>
        <View style={{ flex: 1, minWidth: 0, gap: space.hair }}>
          <Text style={{ ...textStyle("body"), numberOfLines: 1, textOverflow: "ellipsis" }}>{props.item.label}</Text>
          <Text style={{ ...textStyle("caption", { color: palette().textMuted }), numberOfLines: 2,
            textOverflow: "ellipsis" }}>{detail()}</Text>
        </View>
      </If>
    </View>
  );
}

export function GlobalSearchPanel(props: {
  open?: () => boolean;
  commands: (query: string) => SearchItem[];
  settings: (query: string) => SearchItem[];
  capabilities: (query: string) => SearchItem[];
  activate: (item: SearchItem) => void;
  icon: (item: SearchItem, fallback: IconName) => IconName;
  shortcut: string;
}) {
  const isOpen = () => (props.open ? props.open() : true);
  const present = signal(untracked(isOpen));
  const progress = createAnimatedValue(untracked(isOpen) ? 1 : 0);
  let activeAnim: CompositeAnimation | null = null;

  cleanup(() => {
    activeAnim?.stop();
  });

  effect(() => {
    const openNow = isOpen();
    if (openNow) {
      if (!untracked(present)) present.set(true);
      activeAnim?.stop();
      const origin = untracked(searchOrigin);
      const enterMs = motionReduced()
        ? REDUCED_MOTION_FADE_MS
        : motionDuration(360, {
            desktopMs: origin.trigger === "keyboard" ? 135 : MOTION_DURATION.menuIn,
            trigger: origin.trigger,
          });
      activeAnim = Animated.timing(progress, {
        toValue: 1,
        duration: enterMs,
        easing: motionReduced() || origin.trigger === "keyboard"
          ? MOTION_EASE_STANDARD_BEZIER
          : MOTION_EASE_DRAWER_BEZIER,
      });
      void activeAnim.start();
      return;
    }

    if (!untracked(present)) return;
    if (isHeadlessMotionSync()) {
      activeAnim?.stop();
      progress.set(0);
      present.set(false);
      return;
    }
    activeAnim?.stop();
    const exitMs = motionReduced() ? REDUCED_MOTION_FADE_MS : MOTION_DURATION.menuOut;
    activeAnim = Animated.timing(progress, {
      toValue: 0,
      duration: exitMs,
      easing: motionReduced() ? MOTION_EASE_STANDARD_BEZIER : MOTION_EASE_DRAWER_BEZIER,
    });
    void activeAnim.start(({ finished }) => {
      if (finished && !isOpen()) present.set(false);
    });
  });

  const panelTransform = (): ViewStyle["transform"] | undefined => {
    if (motionReduced()) return undefined;
    const origin = searchOrigin();
    const win = windowSize();
    if (compactLayout()) {
      // Mobile: glide upward from the tapped search bar into the top bar.
      const startDy = origin.rect
        ? Math.max(-40, Math.min(120, Math.round(origin.rect.y - space.md)))
        : 24;
      return [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [startDy, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
      ];
    }
    if (origin.trigger === "pointer" && origin.rect && win.width > 0 && win.height > 0) {
      const targetCenterX = win.width / 2;
      const targetTopY = Math.max(metrics.viewportGutter, (win.height - metrics.height) / 2);
      const dx = Math.max(-96, Math.min(96, Math.round((origin.rect.x + origin.rect.width / 2 - targetCenterX) * 0.28)));
      const dy = Math.max(-64, Math.min(64, Math.round((origin.rect.y - targetTopY) * 0.28)));
      return [
        { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
      ];
    }
    // Keyboard ⌘K: ultra-crisp minimal nudge so rapid power-user invocations stay instant.
    return [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
    ];
  };

  const panelOpacity = () => {
    if (motionReduced()) {
      return progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" });
    }
    return progress.interpolate({ inputRange: [0, 0.32, 1], outputRange: [0, 1, 1], extrapolate: "clamp" });
  };

  const bodyOpacity = () => {
    if (motionReduced() || searchOrigin().trigger === "keyboard") return 1;
    // Destination results fade in cleanly past ~42% of the search bar lift.
    return progress.interpolate({ inputRange: [0, 0.42, 1], outputRange: [0, 0, 1], extrapolate: "clamp" });
  };

  const closeBtnTransform = (): ViewStyle["transform"] | undefined => {
    if (motionReduced() || !compactLayout()) return undefined;
    return [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }];
  };

  const backdropOpacity = () =>
    progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" });

  return (
    <If when={present()}>
      <GlobalSearchDialogContent
        {...props}
        open={isOpen}
        backdropOpacity={backdropOpacity}
        panelOpacity={panelOpacity}
        panelTransform={panelTransform}
        bodyOpacity={bodyOpacity}
        closeBtnTransform={closeBtnTransform}
      />
    </If>
  );
}

function GlobalSearchDialogContent(props: {
  open: () => boolean;
  commands: (query: string) => SearchItem[];
  settings: (query: string) => SearchItem[];
  capabilities: (query: string) => SearchItem[];
  activate: (item: SearchItem) => void;
  icon: (item: SearchItem, fallback: IconName) => IconName;
  shortcut: string;
  backdropOpacity: () => AnimatedNode | number;
  panelOpacity: () => AnimatedNode | number;
  panelTransform: () => ViewStyle["transform"] | undefined;
  bodyOpacity: () => AnimatedNode | number;
  closeBtnTransform: () => ViewStyle["transform"] | undefined;
}) {
  const selected = signal<string | null>(null);
  const selectedNode = signal<ViewRef | null>(null);
  const detail = signal<EntityKind | null>(null);
  const inputFocused = signal(false);
  const composing = signal(false);
  const width = signal<number>(metrics.width - 2 * (metrics.padding - ROW_PAD));
  const itemRefs = new Map<string, ViewRef>();
  let input: InputRef | null = null;
  let scroll: ScrollRef | null = null;
  let lastBack = -Infinity;
  let context = [deviceContext(), activeWorkspaceId()];
  const overview = () => effectiveSearchScope() === "all" && !searchText() && !detail();

  const views = computed(() => {
    const query = searchText();
    const scope = effectiveSearchScope();
    const commands = scope === "content" ? [] : props.commands(query);
    const items = [
      ...(overview() ? frequentCommands.flatMap(id => commands.filter(item => item.id === id)) : commands),
      ...(scope === "content" ? [] : props.capabilities(query)),
      ...(scope === "all" && !searchActionPrefix() ? [...props.settings(query), ...searchWorkspaceItems(query)] : []),
      ...(scope === "actions" ? [] : searchItems()),
    ];
    return groups.flatMap(group => {
      if (detail() && group.kind !== detail()) return [];
      const rows = items.filter(item => item.kind === group.kind);
      if (!rows.length) return [];
      const entity = group.kind === "workspace" || group.kind === "assistant";
      const preview = entity && overview();
      const cards = cardGroups.has(group.kind);
      const layout = query && cards ? "filtered" : group.kind === "command" ? "actions" : "list";
      return [{ ...group, rows: preview ? rows.slice(0, PREVIEW_ROWS) : rows, total: rows.length,
        preview, cards, layout }];
    });
  });
  const results = computed(() => views().flatMap(group => group.rows));
  const actionColumns = () => windowSize().width <= 700 ? 1 : windowSize().width <= 980 ? 2 : 3;
  const filteredColumns = () => width() <= 420 ? 1 : width() <= 600 ? 2 : 3;
  const highlight = (item: SearchItem | undefined, reveal = false) => {
    const node = item ? itemRefs.get(item.id) ?? null : null;
    selected.set(item?.id ?? null);
    selectedNode.set(node);
    if (reveal) node?.reveal({ vertical: "nearest", animated: false });
  };

  const reset = (group: EntityKind | null = null) => {
    detail.set(group);
    highlight(undefined);
    scroll?.scrollTo({ y: 0, animated: false });
  };
  effect(() => {
    const next = [deviceContext(), activeWorkspaceId()];
    if (next[0] === context[0] && next[1] === context[1]) return;
    context = next;
    untracked(() => { reset(); refreshGlobalSearch(); });
  });

  const dismiss = () => {
    if (composing()) return;
    if (detail()) {
      lastBack = Date.now();
      reset();
      input?.focus();
    } else if (Date.now() - lastBack > 150) {
      closeGlobalSearch();
    }
  };
  cleanup(() => {
    inputFocused.set(false);
    composing.set(false);
  });
  effect(() => (props.open() ? registerEscapeDismiss(dismiss) : undefined));

  const move = (key: string) => {
    const rows = results();
    const at = rows.findIndex(item => item.id === selected());
    switch (key) {
      case "down": highlight(rows[Math.min(rows.length - 1, at + 1)], true); break;
      case "up": highlight(rows[Math.max(0, at - 1)], true); break;
      case "home": highlight(rows[0], true); break;
      case "end": highlight(rows.at(-1), true); break;
    }
  };
  const navigate = ({ keystroke }: { keystroke: string }) => move(keystroke);
  bindPickerNavigation(inputFocused, composing, () => results().length > 0,
    { up: navigate, down: navigate, home: navigate, end: navigate });
  const submit = () => {
    if (composing()) return;
    const rows = results();
    const item = rows.find(entry => entry.id === selected()) ?? rows[0];
    if (item) props.activate(item);
  };
  const edit = (query: string) => { setSearchQuery(query); reset(); };
  const chooseScope = (next: SearchScope) => { setSearchScope(next); reset(); };
  const emptyLabel = () => effectiveSearchScope() === "content" && searchText().length < 2
    ? tr("search.typeForContent") : tr("search.noMatches");
  const horizontalInset = () => compactLayout() ? space.md : metrics.padding;
  // Rows pad themselves, so the list's own inset is what lines their icons up with the field's.
  const listInset = () => overview() ? horizontalInset() : Math.max(0, horizontalInset() - ROW_PAD);
  const groupPadding = () => overview() || detail() ? 0 : ROW_PAD;
  const splitEntities = () => overview() && !compactLayout() && windowSize().width > 700;
  const showFooter = () => !compactLayout() && Boolean(searchQuery().trim() || detail() || searchNotice());
  const material = () => platform.desktop && platform.idiom !== "terminal" && !compactLayout()
    ? designControlColors()?.searchDialogMaterial : undefined;

  return (
    <Dialog
      open={true}
      animation="none"
      accessibilityLabel={tr("nav.search")}
      closeOnBackdropPress={false}
      closeOnEscape={false}
      closeOnSwipe={false}
      onCancel={dismiss}
      backdropTestID="global-search-backdrop"
      backdropStyle={{
        position: "absolute",
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        opacity: props.backdropOpacity(),
        backgroundColor: palette().scrimBg,
        backdropFilter: "blur(16px)",
        pointerEvents: "none",
      }}
      style={{
        position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center",
        justifyContent: "center", padding: compactLayout() ? space.md : metrics.viewportGutter,
        pointerEvents: props.open() ? "box-none" : "none",
      }}
    >
      <View focusable={false} onPress={props.open() ? closeGlobalSearch : undefined}
        style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, pointerEvents: props.open() ? "auto" : "none" }} />
      <View role="dialog" accessibilityLabel="global-search-dialog" accessibilityElementsHidden={!props.open()} style={{
        width: "100%", maxWidth: metrics.width, height: metrics.height, maxHeight: "100%",
        minHeight: 0, flexShrink: 1, borderWidth: 1, borderColor: palette().borderSubtle,
        borderRadius: metrics.radius, borderCurve: "continuous", overflow: "hidden",
        backgroundColor: material() ? "transparent" : palette().surfaceElevated,
        boxShadow: material()?.shadow ?? palette().shadowOverlay,
        opacity: props.panelOpacity(),
        transform: props.panelTransform(),
        pointerEvents: props.open() ? "auto" : "none",
      }}>
        <If when={material()}>
          {glass => (
            <View accessibilityElementsHidden style={{
              position: "absolute", top: 0, bottom: 0, left: 0, right: 0, pointerEvents: "none",
              backgroundColor: glass().tint, backdropFilter: glass().blur, borderRadius: metrics.radius,
            }} />
          )}
        </If>
        <Toolbar size="md" style={{
          paddingLeft: horizontalInset(), paddingRight: horizontalInset(), paddingVertical: space.chip,
          borderColor: inputFocused() ? palette().border : palette().borderSubtle, backgroundColor: "transparent",
        }}
          leading={<SearchField variant="embedded" autoFocus
            inputRef={node => { input = node; }}
            value={searchQuery()} placeholder={tr("search.placeholder")}
            accessibilityLabel="global-search-input" accessibilityExpanded={true}
            accessibilityActiveDescendant={selectedNode()}
            onChange={edit} onSubmit={submit}
            onFocus={() => inputFocused.set(true)} onBlur={() => inputFocused.set(false)}
            onCompositionChange={composing.set}
            onClear={() => { edit(""); input?.focus(); }} clearTestID="global-search-clear"
            shortcut={compactLayout() ? undefined : props.shortcut}
            trailing={<If when={searchBusy()}><Spinner size={13} color={palette().accent} /></If>}
            style={{ flex: 1, height: metrics.queryHeight }} />}
          trailing={compactLayout() ? <IconButton icon="close" size="sm" accessibilityLabel="global-search-close"
            tooltip={tr("common.closeEsc")} onPress={closeGlobalSearch} /> : undefined} />
        <Scroll smoothWheel horizontal scrollbar={false} style={{ flexShrink: 0, marginTop: metrics.scopeGap }} contentStyle={{
          paddingHorizontal: horizontalInset(),
        }}>
          <TabGroup size="sm" value={effectiveSearchScope()} onChange={chooseScope}
            items={scopes.map(([value, label]) => ({ value, label: tr(label),
              disabled: searchActionPrefix() && value !== "actions", testID: `global-search-scope-${value}` }))} />
        </Scroll>
        <Scroll smoothWheel ref={node => { scroll = node; }} role="listbox" scrollbar={true} style={{ flex: 1, minHeight: 0, opacity: props.bodyOpacity() }}
          contentStyle={{ paddingHorizontal: listInset(), paddingTop: compactLayout() ? space.xxl : metrics.resultsGap,
            paddingBottom: space.md, gap: space.md }}>
          <If when={searchNotice()}>
            {notice => <FloatingNotice tone="warning" message={localizeHostError(notice())} />}
          </If>
          <If when={results().length === 0 && !searchBusy()}>
            <Text style={{ ...textStyle("caption"), textAlign: "center", padding: space.lg }}>{emptyLabel()}</Text>
          </If>
          <View onLayout={event => { if (event.bounds.size.width > 0) width.set(event.bounds.size.width); }}
            style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.md, rowGap: space.lg }}>
            <Each of={views()} key={group => group.kind}>
              {group => {
                const count = () => group().layout === "actions" ? actionColumns() : group().layout === "filtered" ? filteredColumns() : 1;
                const groupWidth = () => splitEntities() && group().preview ? (width() - space.md) / 2 : width();
                const gap = () => group().layout !== "list" ? space.md : group().cards ? space.xs : 0;
                const itemWidth = () => (groupWidth() - (count() - 1) * gap()) / count();
                const title = () => tr(group().kind === "command" && !searchText()
                  && effectiveSearchScope() === "all" ? "search.frequentActions" : group().title);
                return <View style={{ width: groupWidth(), maxWidth: "100%", gap: space.md }}>
                  <View style={{ flexDirection: "row", alignItems: "center",
                    gap: space.xs, paddingLeft: groupPadding() }}>
                    <If when={detail()}>
                      <IconButton icon="chevron-left" size="sm" tooltip={tr("search.groupBack")}
                        accessibilityLabel="global-search-group-back" onPress={() => { reset(); input?.focus(); }} />
                    </If>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ ...textStyle("body"), fontWeight: "600" }}>{title()}</Text>
                      <Text style={textStyle("label", { color: palette().textSecondary, tabular: true })}>
                        {tr("search.groupCount", { count: group().total })}
                      </Text>
                    </View>
                    <If when={group().preview && group().total > group().rows.length}>
                      <Button variant="ghost" size="xs" style={{ flexShrink: 0 }} trailingIcon="chevron-right"
                        label={tr("search.showAll", { count: group().total })}
                        accessibilityLabel={`global-search-show-all-${group().kind}`}
                        onPress={() => { reset(group().kind as EntityKind); input?.focus(); }} />
                    </If>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: gap() }}>
                    <Each of={group().rows} key={item => item.id}>
                      {item => {
                        const id = () => `global-search-item-${item().id}`;
                        const isSelected = () => selected() === item().id;
                        const icon = () => props.icon(item(), group().icon);
                        const activate = () => props.activate(item());
                        const onHover = () => highlight(item());
                        const remember = (node: ViewRef | null) => {
                          if (node) itemRefs.set(item().id, node);
                          else itemRefs.delete(item().id);
                          if (isSelected()) selectedNode.set(node);
                        };
                        return (
                          <View style={{ width: itemWidth(), minWidth: 0 }}>
                            <If when={group().cards} else={
                              <SearchRow item={item()} icon={icon()} stacked={group().kind === "message" || Boolean(item().controlDestination)}
                                selected={isSelected()} testID={id()} onHover={onHover} onPress={activate} viewRef={remember} />
                            }>
                              <ActionCard icon={icon()} iconColor={actionColor(item())} compact={group().kind === "command"}
                                label={item().label} detail={group().layout === "actions" || (overview() && group().kind === "assistant") ? undefined : item().detail}
                                selected={isSelected()} testID={id()} onHover={onHover} onPress={activate} viewRef={remember} />
                            </If>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </View>;
              }}
            </Each>
          </View>
        </Scroll>
        <If when={showFooter()}>
          <View style={{ flexDirection: "row", flexShrink: 0, alignItems: "center", justifyContent: "space-between",
            borderTopWidth: 1, borderColor: palette().borderSubtle, paddingHorizontal: horizontalInset(), paddingVertical: space.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
              <KbdHint keys="↑↓" /><Text style={textStyle("caption")}>{tr("search.hintNavigate")}</Text>
              <KbdHint keys="↵" /><Text style={textStyle("caption")}>{tr("search.hintOpen")}</Text>
              <KbdHint keys="Esc" /><Text style={textStyle("caption")}>{tr("search.hintClose")}</Text>
            </View>
            <Text style={textStyle("caption", { tabular: true })}>{summary(results().length)}</Text>
          </View>
        </If>
      </View>
      <ToastHost inOverlay />
    </Dialog>
  );
}
