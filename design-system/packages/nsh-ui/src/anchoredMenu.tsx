import {
  Scroll, Text, View, computed, effect, keymap, safeArea, signal, untracked, windowSize,
  type Align, type Bounds, type JSX, type KeyEvent, type Placement, type Point, type ViewRef, type ViewStyle,
} from "nsh";
import { focusPaint, sizeToken, space, token, useAppearance, type UiAppearance } from "./appearance";
import { Icon, type LibraryIconName } from "./icon";
import { MenuConfirmItem, MenuItem, MenuList, MenuSection, MenuSeparator } from "./menu";
import {
  MOTION_DURATION, MOTION_EASE_DRAWER_BEZIER, SlidingRowHighlight, createMenuItemStaggerOpacity,
  popoverOrigin, popupMenuTransform, pressTransition, tactileActiveStyle,
} from "./motion";
import { registerEscapeDismiss } from "./overlayStack";
import { PopupOverlay, PopupPresence, usePopupOpen, usePopupProgress } from "./popupPresence";
import { overlayFrameStyle } from "./surfaces";

/** Debounces one Escape arriving through both the overlay and keymap. */
const ESCAPE_SAME_PRESS_MS = 150;

const menuSize = (name: string) => sizeToken("overlay.menu." + name);

function textSize(size: number) {
  return useAppearance().scaleText?.(size) ?? size;
}

function textLineHeight(size: number, leading: number) {
  return Math.round(textSize(size) * leading);
}

/** Line height of a list row's title; glyphs and trailing marks centre on it. */
export function listRowTitleLineHeight(): number {
  return textLineHeight(13, 1.35);
}

/** Hover / keyboard-active fill that stays visible on any surface, popovers included. */
export function listRowHoverBg(): string {
  return token("color.action.quiet.hover");
}

/** Let the rendered rows determine width up to the reading width and the overlay's window margins. */
export function popoverWidth(maxWidth = 340, appearance: UiAppearance = useAppearance()): Pick<ViewStyle, "width" | "maxWidth"> {
  const insets = safeArea();
  const horizontalMargin = sizeToken("space.2", appearance);
  return {
    width: "fit-content",
    maxWidth: Math.max(0, Math.min(maxWidth, windowSize().width - insets.left - insets.right - 2 * horizontalMargin)),
  };
}

/** The floating surface of menus, selects and pickers. */
export function menuSurfaceStyle(): ViewStyle {
  return overlayFrameStyle("menu");
}

export interface ListRowContentProps {
  icon?: LibraryIconName;
  iconColor?: string;
  /** Reserve the leading icon column so rows without icons align with icon-bearing siblings. */
  reserveIconSlot?: boolean;
  /** A custom glyph in place of `icon` (avatar, device glyph, state mark). */
  leading?: JSX.Element;
  title: string;
  titleColor?: string;
  titleWeight?: "400" | "500" | "600";
  titleOverflow?: "ellipsis" | "ellipsis-middle";
  subtitle?: string;
  subtitleOverflow?: "ellipsis" | "ellipsis-middle";
  subtitleLines?: number;
  /** Marks on the title line: a check, a shortcut, a ↵ hint. */
  trailing?: JSX.Element;
}

export function ListRowContent(props: ListRowContentProps) {
  const lineHeight = () => listRowTitleLineHeight();
  return (
    <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: menuSize("itemGap") }}>
      <If when={Boolean(props.leading) || Boolean(props.icon) || Boolean(props.reserveIconSlot)}>
        <View
          style={{
            height: lineHeight(),
            minWidth: 16,
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <If
            when={Boolean(props.leading)}
            else={
              <Icon name={props.icon} size={menuSize("itemIconSize")}
                tint={props.iconColor ?? token("color.content.muted")} />
            }
          >
            {props.leading}
          </If>
        </View>
      </If>
      <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            color: props.titleColor ?? token("color.content.primary"),
            fontSize: textSize(13),
            fontWeight: props.titleWeight ?? "400",
            lineHeight: lineHeight(),
            numberOfLines: 1,
            textOverflow: props.titleOverflow ?? "ellipsis",
          }}
        >
          {props.title}
        </Text>
        <If when={props.subtitle ?? ""}>
          {sub => (
            <Text
              style={{
                color: token("color.content.muted"),
                fontSize: textSize(12),
                lineHeight: textLineHeight(12, 1.35),
                fontVariant: ["tabular-nums"],
                numberOfLines: props.subtitleLines ?? 1,
                textOverflow: props.subtitleOverflow ?? "ellipsis",
              }}
            >
              {sub()}
            </Text>
          )}
        </If>
      </View>
      <If when={Boolean(props.trailing)}>
        <View
          style={{
            height: lineHeight(),
            flexShrink: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: space(2),
          }}
        >
          {props.trailing}
        </View>
      </If>
    </View>
  );
}

export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: LibraryIconName;
  /** Optional second-line muted description below `label`. */
  hint?: string;
  /** Optional hover tooltip helper (keeps the menu row single-line). */
  tooltip?: string;
  /** Compact single-line right-aligned muted hint on the same row as `label`. */
  trailingHint?: string;
  shortcut?: string;
  active?: boolean;
  /** Allow several selections without reopening the menu. */
  keepOpenOnSelect?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Renders a subtle hairline divider above this item. */
  separator?: boolean;
  /** Non-interactive section group header label (e.g. "Peer Devices", "SSH Hosts"). */
  header?: boolean;
  /** Transforms this menu row in-place into "Cancel | Confirm" instead of popping a modal. */
  confirmDelete?: boolean;
  /** Optional label for the in-place confirm button (defaults to the supplied confirmation label). */
  confirmLabel?: string;
  /** Optional accessibilityLabel for the in-place confirm button. */
  confirmAccessibilityLabel?: string;
  /** Optional accessibilityLabel for the in-place cancel button. */
  cancelAccessibilityLabel?: string;
  accessibilityLabel?: string;
  testID?: string;
  confirmTestID?: string;
  onSelect?: () => void;
}

export interface DropdownMenuProps {
  open: boolean;
  anchor: ViewRef | Point | Bounds | null | undefined;
  items: ReadonlyArray<DropdownMenuItem>;
  placement?: Placement;
  align?: Align;
  offset?: number;
  maxHeight?: number;
  onClose: () => void;
  onExitComplete?: () => void;
  compactItemHeight?: number;
  instantMotion?: boolean;
  confirmationLabels: { cancel: string; confirm: string };
  renderTooltip?: (label: string) => JSX.Element;
  dangerPressed?: string;
}

function AnchoredMenuList(props: Pick<DropdownMenuProps, "compactItemHeight" | "instantMotion" |
  "confirmationLabels" | "renderTooltip" | "dangerPressed"> & {
  items: ReadonlyArray<DropdownMenuItem>;
  placement: Placement;
  align: Align;
  maxHeight: number;
  confirmingId: string | null;
  onConfirmingChange: (id: string | null) => void;
  onDismiss: () => void;
  onClose: () => void;
}) {
  const popupProgress = usePopupProgress();
  const open = usePopupOpen();
  const confirmingId = () => props.confirmingId;
  const enabledItems = () => props.items.filter(item => !item.header && !item.disabled && item.label);
  const hasLeadingIcon = () => props.items.some(item => !item.header && Boolean(item.icon));
  const activeId = signal<string | null>(enabledItems()[0]?.id ?? null);
  const activeDescendant = signal<ViewRef | null>(null);
  const rowRefs = new Map<string, ViewRef>();
  const rowMetrics = signal<Record<string, { wrapY: number; itemY: number; height: number }>>({});
  let menuRef: ViewRef | null = null;

  const updateRowMetric = (id: string, patch: Partial<{ wrapY: number; itemY: number; height: number }>) => {
    rowMetrics.update(current => {
      const prev = current[id] ?? { wrapY: 0, itemY: 0, height: 0 };
      const next = { ...prev, ...patch };
      if (prev.wrapY === next.wrapY && prev.itemY === next.itemY && prev.height === next.height) return current;
      return { ...current, [id]: next };
    });
  };
  const activeItem = () => {
    const id = activeId();
    if (!id || confirmingId() !== null) return null;
    return props.items.find(item => item.id === id && !item.header && !item.disabled) ?? null;
  };
  const activeHighlightRect = computed<{ y: number; height: number } | null>(() => {
    const item = activeItem();
    if (!item) return null;
    const metric = rowMetrics()[item.id];
    if (!metric || metric.height <= 0) return null;
    return { y: metric.wrapY + metric.itemY, height: metric.height };
  });

  const highlight = (id: string | null, reveal = false) => {
    const node = id === null ? null : rowRefs.get(id) ?? null;
    activeId.set(id);
    activeDescendant.set(node);
    if (reveal) node?.reveal({ vertical: "nearest", animated: false });
  };
  effect(() => {
    const items = enabledItems();
    untracked(() => {
      if (!items.some(item => item.id === activeId())) highlight(items[0]?.id ?? null);
    });
  });

  effect(() => {
    if (!open()) return;
    untracked(() => highlight(enabledItems()[0]?.id ?? null));
    return registerEscapeDismiss(props.onDismiss);
  });

  const activate = (item: DropdownMenuItem) => {
    if (!open() || item.disabled) return;
    highlight(item.id);
    if (item.confirmDelete) {
      props.onConfirmingChange(item.id);
      return;
    }
    if (!item.keepOpenOnSelect) props.onClose();
    item.onSelect?.();
  };

  const move = (step: 1 | -1) => {
    const items = enabledItems();
    if (!items.length) return;
    const current = items.findIndex(item => item.id === activeId());
    const index = current < 0 && step < 0 ? 0 : current;
    highlight(items[(index + step + items.length) % items.length].id, true);
  };
  const pick = () => {
    const item = enabledItems().find(item => item.id === activeId());
    if (item) activate(item);
  };
  effect(() => {
    if (!open() || confirmingId() !== null) return;
    menuRef?.focus();
    const unbindArrows = keymap.bind({
      up: () => move(-1),
      down: () => move(1),
    }, { when: "notEditing", forFocus: true, overFocused: true, repeat: true });
    const unbindActions = keymap.bind({
      home: () => highlight(enabledItems()[0]?.id ?? null, true),
      end: () => highlight(enabledItems().at(-1)?.id ?? null, true),
      enter: pick,
      space: pick,
    }, { when: "notEditing", forFocus: true, overFocused: true });
    return () => {
      unbindArrows();
      unbindActions();
    };
  });
  const typeahead = ({ key, modifiers, defaultPrevented }: KeyEvent) => {
    if (!open() || confirmingId() !== null || defaultPrevented || key.length !== 1 || !key.trim()
      || modifiers.alt || modifiers.control || modifiers.platform) return;
    const items = enabledItems();
    const after = items.findIndex(item => item.id === activeId()) + 1;
    const query = key.toLowerCase();
    const next = [...items.slice(after), ...items.slice(0, after)]
      .find(item => item.label.trimStart().toLowerCase().startsWith(query));
    if (next) highlight(next.id, true);
  };

  return (
    <MenuList
      ref={node => { menuRef = node; node?.focus(); }}
      focusable={true}
      accessibilityActiveDescendant={activeDescendant()}
      onKeyDown={typeahead}
      style={[
        {
          ...menuSurfaceStyle(),
          ...popoverWidth(),
          maxHeight: props.maxHeight,
          padding: menuSize("surfacePadding"),
          transformOrigin: popoverOrigin(props.placement, props.align),
          transform: popupMenuTransform(popupProgress, props.placement),
        },
      ]}
    >
      <Scroll
        smoothWheel
        style={{
          flexShrink: 1,
          minHeight: 0,
          maxHeight: Math.max(96, props.maxHeight - menuSize("surfacePadding") * 2),
        }}
        scrollbar={true}
      >
        <View style={{ position: "relative", gap: menuSize("rowGap") }}>
          <SlidingRowHighlight
            activeRect={activeHighlightRect}
            instant={props.instantMotion}
            backgroundColor={() => (activeItem()?.danger ? token("color.status.danger.surface") : listRowHoverBg())}
            radius={menuSize("itemRadius")}
          />
          <Each of={props.items} key={item => item.id}>
            {(item, index) => {
              const rowOpacity = createMenuItemStaggerOpacity(index, open, () => Boolean(props.instantMotion));
              return (
              <View
                onLayout={event => updateRowMetric(item().id, { wrapY: event.bounds.origin.y })}
                style={{ gap: menuSize("rowGap"), opacity: rowOpacity() }}
              >
                <If when={item().separator}><MenuSeparator /></If>
                <If when={item().header && item().label}><MenuSection label={item().label} /></If>
                <If when={!item().header && Boolean(item().label)}>
                  <If
                    when={Boolean(item().confirmDelete && confirmingId() === item().id)}
                    else={
                      <MenuItem
                        ref={node => {
                          const id = item().id;
                          if (node) rowRefs.set(id, node);
                          else rowRefs.delete(id);
                          if (id === activeId()) activeDescendant.set(node);
                        }}
                        onLayout={event =>
                          updateRowMetric(item().id, {
                            itemY: event.bounds.origin.y,
                            height: event.bounds.size.height,
                          })}
                        testID={item().testID}
                        focusable={false}
                        disabled={item().disabled}
                        tooltip={item().tooltip && !props.compactItemHeight ? props.renderTooltip?.(item().tooltip!) ?? item().tooltip : undefined}
                        label={item().accessibilityLabel ?? item().label}
                        accessibilityHint={item().tooltip}
                        selected={Boolean(item().active)}
                        onMouseEnter={() => { if (!item().disabled && confirmingId() === null) highlight(item().id); }}
                        onPress={() => activate(item())}
                        style={{
                          minHeight: props.compactItemHeight ?? menuSize("itemHeight"),
                          flexDirection: "row",
                          alignItems: "center",
                          paddingHorizontal: menuSize("itemPaddingInline"),
                          paddingVertical: space(1),
                          borderRadius: menuSize("itemRadius"),
                          borderCurve: "continuous",
                          backgroundColor:
                            confirmingId() === null &&
                            activeId() === item().id &&
                            !item().disabled &&
                            !activeHighlightRect()
                              ? (item().danger ? token("color.status.danger.surface") : listRowHoverBg())
                              : "transparent",
                          cursor: item().disabled ? "not-allowed" : "pointer",
                          userSelect: "none",
                          ...pressTransition(MOTION_DURATION.fast),
                        }}
                        activeStyle={tactileActiveStyle(0.985, {
                          backgroundColor: item().danger
                            ? props.dangerPressed ?? token("color.status.danger.surface")
                            : token("color.action.neutral.surfaceHover"),
                        })}
                        focusVisibleStyle={focusPaint(-1)}
                      >
                        <ListRowContent
                          icon={item().icon}
                          reserveIconSlot={hasLeadingIcon()}
                          iconColor={item().danger ? token("color.status.danger.content") : token("color.content.secondary")}
                          title={item().label}
                          titleColor={item().danger ? token("color.status.danger.content") : token("color.content.primary")}
                          titleWeight={item().active ? "500" : "400"}
                          subtitle={item().hint}
                          subtitleLines={2}
                          trailing={
                            item().trailingHint || item().shortcut || item().active ? (
                              <>
                                <If when={item().trailingHint ?? ""}>
                                  {trailingText => (
                                    <Text
                                      style={{
                                        maxWidth: 120,
                                        color: token("color.content.muted"),
                                        fontSize: textSize(12),
                                        lineHeight: textLineHeight(12, 1.3),
                                        numberOfLines: 1,
                                        textOverflow: "ellipsis",
                                      }}
                                    >
                                      {trailingText()}
                                    </Text>
                                  )}
                                </If>
                                <If when={item().shortcut ?? ""}>
                                  {shortcutText => (
                                    <Text
                                      style={{
                                        color: token("color.content.muted"),
                                        fontSize: textSize(12),
                                        fontVariant: ["tabular-nums"],
                                        lineHeight: textLineHeight(12, 1.3),
                                      }}
                                    >
                                      {shortcutText()}
                                    </Text>
                                  )}
                                </If>
                                <If when={Boolean(item().active)}>
                                  <Icon name="check" size={13} tint={token("color.accent.default")} />
                                </If>
                              </>
                            ) : undefined
                          }
                        />
                      </MenuItem>
                    }
                  >
                    <MenuConfirmItem label={item().id + "-inline-confirm"} compact={Boolean(props.compactItemHeight)}
                      cancelLabel={props.confirmationLabels.cancel} confirmLabel={item().confirmLabel ?? props.confirmationLabels.confirm}
                      cancelAccessibilityLabel={item().cancelAccessibilityLabel ?? item().id + "-cancel"}
                      confirmAccessibilityLabel={item().confirmAccessibilityLabel ?? item().id + "-confirm"}
                      confirmTestID={item().confirmTestID}
                      onCancel={() => props.onConfirmingChange(null)}
                      onConfirm={() => { props.onClose(); item().onSelect?.(); }} />
                  </If>
                </If>
              </View>
              );
            }}
          </Each>
        </View>
      </Scroll>
    </MenuList>
  );
}

export function DropdownMenu(props: DropdownMenuProps) {
  const effectivePlacement = signal<Placement | null>(null);
  const availableHeight = signal<number | null>(null);
  const confirmingId = signal<string | null>(null);
  let lastInlineDismiss = -Infinity;
  const resetMenu = () => {
    effectivePlacement.set(null);
    availableHeight.set(null);
    confirmingId.set(null);
    lastInlineDismiss = -Infinity;
  };
  effect(() => { if (props.open) resetMenu(); });
  const closeMenu = (restoreFocus: boolean) => {
    const anchor = props.anchor;
    props.onClose();
    if (restoreFocus && anchor && "focus" in anchor) anchor.focus();
  };
  const dismiss = () => {
    // A single Escape can reach both the keymap and the platform overlay.
    const now = Date.now();
    if (confirmingId() !== null) {
      lastInlineDismiss = now;
      confirmingId.set(null);
    } else if (now - lastInlineDismiss > ESCAPE_SAME_PRESS_MS) {
      closeMenu(true);
    }
  };

  const resolvedPlacement = (): Placement =>
    effectivePlacement() ?? props.placement ?? "bottom";

  const resolvedMaxHeight = (): number => {
    const requested = props.maxHeight ?? menuSize("maxBlockSize");
    const avail = availableHeight();
    if (avail && avail > 0) return Math.max(120, Math.min(requested, Math.floor(avail - 4)));
    return requested;
  };

  return (
    <PopupPresence
      when={props.open && props.anchor != null ? props.items : null}
      enterDuration={props.compactItemHeight ? MOTION_DURATION.menuInMobile : MOTION_DURATION.menuIn}
      exitDuration={MOTION_DURATION.menuOut}
      easing={MOTION_EASE_DRAWER_BEZIER}
      onExitComplete={props.onExitComplete}
    >
      {items => <PopupOverlay
        opaqueSurface
        anchor={props.anchor ?? null}
        placement={props.placement ?? "bottom"}
        align={props.align ?? "start"}
        offset={props.offset ?? 6}
        margin={8}
        onPosition={pos => {
          effectivePlacement.set(pos.placement);
          availableHeight.set(pos.available.height);
        }}
        onPressOutside={() => closeMenu(false)}
        onCancel={dismiss}
      >
        <AnchoredMenuList
          compactItemHeight={props.compactItemHeight}
          instantMotion={props.instantMotion}
          confirmationLabels={props.confirmationLabels}
          renderTooltip={props.renderTooltip}
          dangerPressed={props.dangerPressed}
          items={items()}
          placement={resolvedPlacement()}
          align={props.align ?? "start"}
          maxHeight={resolvedMaxHeight()}
          confirmingId={confirmingId()}
          onConfirmingChange={id => confirmingId.set(id)}
          onDismiss={dismiss}
          onClose={() => closeMenu(true)}
        />
      </PopupOverlay>}
    </PopupPresence>
  );
}
