import { SplitHandle as LibrarySplitHandle, type SplitHandleProps as LibrarySplitHandleProps } from "../../../../design-system/packages/nsh-ui/src/navigation";
// Reusable OpenBitFun controls and layout primitives. Read signals inside JSX
// prop expressions because NSH component bodies execute once.

import {
  Text,
  View,
  cleanup,
  computed,
  context,
  effect,
  signal,
  type Align,
  type InputRef,
  type JSX,
  type Placement,
  type StyleProp,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { Tab, Tabs, Tooltip, type InputProps } from "nsh/base";
import { UiTheme } from "../../../../design-system/packages/nsh-ui/src/appearance";
import { Button as LibraryButton, IconButton as LibraryIconButton } from "../../../../design-system/packages/nsh-ui/src/controls";
import { Alert } from "../../../../design-system/packages/nsh-ui/src/feedback";
import { SkeletonBlock as LibrarySkeletonBlock } from "../../../../design-system/packages/nsh-ui/src/content";
import { FieldRow, FormSection, FormSectionHeader, FieldControlRail, fieldInlineRowStyle, fieldRowInset,
  type FieldRowProps, type FormSectionProps } from "../../../../design-system/packages/nsh-ui/src/formLayout";
import { FieldInput as LibraryFieldInput, FieldSurface } from "../../../../design-system/packages/nsh-ui/src/fieldSurface";
import { SegmentedControl } from "../../../../design-system/packages/nsh-ui/src/segmented";
import { KeyHint as LibraryKeyHint, StatusPill as LibraryStatusPill } from "../../../../design-system/packages/nsh-ui/src/selection";
import { Switch as SharedSwitch } from "../../../../design-system/packages/nsh-ui/src/switch";
import { designTokens } from "../generated/designTokens";
import { tr } from "../i18n";
import {
  SurfaceContext,
  compactLayout,
  componentAppearance,
  componentChromeAppearance,
  controlHeight,
  designControlColors,
  elevationShadow,
  fontMono,
  fontSans,
  inputFontSans,
  layout,
  isLightAppearance,
  motionTiming,
  palette,
  radii,
  space,
  springs,
  surfaceFocusColor,
  surfaceWorkingColor,
  textLineHeight,
  textSize,
  textStyle,
  textTracking,
  type ControlSize,
  type SurfacePlane,
  touchSlop,
} from "../theme";
import { ModalFormContext } from "./modalForm";
import { BotCharacter, Icon, workspaceIconName, type IconName } from "./icons";
import {
  MOTION_DURATION,
  MOTION_EASE_STANDARD,
  SelectionCapsule,
  Spinner,
  createPopupFade,
  motionReduced,
  paintTransition,
  pressTransition,
  tactileActiveStyle,
  type CapsuleFrame,
} from "./motion";

// --- Styled Tooltip Bubble (`nsh/base` <Tooltip>) ---

// Shared warm-window state: once a toolbar tooltip has opened, hovering an
// adjacent tooltip within 380ms opens it immediately with zero entrance delay.
const tooltipWarm = signal(false);
const tooltipDismissEpoch = signal(0);
let tooltipCoolTimer: ReturnType<typeof setTimeout> | null = null;

/** Dismisses any open hover/focus tooltip immediately and resets warmup so newly mounted replacements under the pointer stay quiet. */
export function dismissAllTooltips(): void {
  if (tooltipCoolTimer) {
    clearTimeout(tooltipCoolTimer);
    tooltipCoolTimer = null;
  }
  tooltipWarm.set(false);
  tooltipDismissEpoch.update(n => n + 1);
}

function markTooltipOpened(): void {
  if (tooltipCoolTimer) clearTimeout(tooltipCoolTimer);
  tooltipCoolTimer = null;
  tooltipWarm.set(true);
}

function markTooltipClosed(): void {
  tooltipWarm.set(true);
  if (tooltipCoolTimer) clearTimeout(tooltipCoolTimer);
  tooltipCoolTimer = setTimeout(() => {
    tooltipCoolTimer = null;
    tooltipWarm.set(false);
  }, 380);
}

export interface TooltipBubbleProps {
  text?: string;
  shortcut?: string;
  placement?: Placement;
  align?: Align;
  offset?: number;
  delay?: number;
  children?: JSX.Element;
}

/**
 * NSH owns hover, keyboard focus and dismissal. Start the visible surface
 * fade when NSH opens it, after any hover delay.
 * Off while `compactLayout()` is set: on a phone a tap leaves the pointer
 * where it was, so a hover tooltip would stay up after the tap.
 */
export function TooltipBubble(props: TooltipBubbleProps) {
  const open = signal(false);
  const fade = createPopupFade(open, 120);
  let lastEpoch = tooltipDismissEpoch();
  effect(() => {
    const epoch = tooltipDismissEpoch();
    if (epoch !== lastEpoch) {
      lastEpoch = epoch;
      if (open()) open.set(false);
    }
  });
  return (
    <Tooltip
      open={open()}
      placement={props.placement ?? "top"}
      align={props.align ?? "center"}
      offset={props.offset ?? 5}
      delay={props.delay !== undefined ? props.delay : tooltipWarm() ? 0 : 420}
      onOpenChange={event => open.set(event.open)}
      onOpen={markTooltipOpened}
      onClose={markTooltipClosed}
      disabled={compactLayout()}
      endingStyle={{ opacity: 0 }}
      style={{ transitionProperty: "opacity", transitionDuration: MOTION_DURATION.fast, transitionTimingFunction: MOTION_EASE_STANDARD }}
    >
      <View
        style={{
          opacity: fade.present() ? fade.opacity : 0,
          flexDirection: "row",
          alignItems: "center",
          gap: space.xs,
          paddingHorizontal: space.sm,
          paddingVertical: space.xs,
          borderRadius: radii.sm,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().popoverBg,
          boxShadow: palette().shadowTooltip,
          maxWidth: 260,
        }}
      >
        <If
          when={Boolean(props.children)}
          else={
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs, minWidth: 0, flexShrink: 1 }}>
              <Text
                style={{
                  flexShrink: 1,
                  minWidth: 0,
                  color: palette().text,
                  fontSize: textSize(12),
                  fontWeight: "400",
                  lineHeight: textLineHeight(12, 16 / 12),
                }}
              >
                {props.text ?? ""}
              </Text>
              <If when={props.shortcut ?? ""}>
                {keys => (
                  <Text
                    style={{
                      flexShrink: 0,
                      color: palette().textElevatedMuted,
                      fontFamily: fontMono(),
                      fontSize: textSize(11),
                      fontWeight: "500",
                      fontVariant: ["tabular-nums"],
                      lineHeight: textLineHeight(11, 14 / 11),
                    }}
                  >
                    {keys()}
                  </Text>
                )}
              </If>
            </View>
          }
        >
          {props.children}
        </If>
      </View>
    </Tooltip>
  );
}

/**
 * Auto-wraps plain string tooltips in a styled `<TooltipBubble>`; passes JSX through.
 * When `redundantLabel` is supplied (e.g. `Button`'s visible label), a plain string
 * tooltip that merely repeats that label is suppressed to avoid noisy echo tooltips.
 */
export function resolveTooltip(
  tip?: string | JSX.Element,
  redundantLabel?: string,
): JSX.Element | undefined {
  if (!tip || compactLayout()) return undefined;
  if (typeof tip === "string") {
    const trimmed = tip.trim();
    if (!trimmed) return undefined;
    if (redundantLabel && trimmed === redundantLabel.trim()) return undefined;
    return <TooltipBubble text={trimmed} />;
  }
  return tip;
}

export function focusRingStyle(surface?: SurfacePlane): ViewStyle {
  return {
    outlineWidth: designTokens.metrics.focus.width,
    outlineColor: surfaceFocusColor(surface ?? SurfaceContext()),
    outlineOffset: designTokens.metrics.focus.offset,
  };
}

// --- Buttons (unmistakable CTA hierarchy, unified controlHeight, tactile 140ms GPU transitions) ---

export type ButtonVariant =
  | "primary"
  | "accent"
  | "secondary"
  | "outline"
  | "ghost"
  | "fill"
  | "glass"
  | "quiet"
  | "text"
  | "danger";
export type ButtonSize = ControlSize;
export type ControlSurface = "canvas" | "chrome";

function controlAppearance(surface?: ControlSurface) {
  if (surface === "chrome") return componentChromeAppearance();
  if (surface === "canvas") return componentAppearance();
  return UiTheme() ?? (SurfaceContext() === "chrome" ? componentChromeAppearance() : componentAppearance());
}

export function FieldInput(props: InputProps) {
  return <UiTheme.Provider value={controlAppearance()}>
    <LibraryFieldInput {...props} />
  </UiTheme.Provider>;
}

export interface ButtonProps {
  testID?: string;
  label: string;
  variant?: ButtonVariant;
  tone?: "neutral" | "danger";
  size?: ButtonSize;
  surface?: ControlSurface;
  pill?: boolean;
  /** Stretch horizontally to fill its parent container (default `false`: hugs content). */
  fullWidth?: boolean;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
  loading?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  tooltip?: string | JSX.Element;
  accessibilityLabel?: string;
  buttonRef?: (node: ViewRef | null) => void;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}

export function Button(props: ButtonProps) {
  const size = () => props.size ?? "md";
  const variant = () => props.variant === "danger" ? "fill" : props.variant ?? "secondary";
  return <UiTheme.Provider value={controlAppearance(props.surface)}>
    <LibraryButton label={props.label} testID={props.testID} variant={variant()}
      tone={props.variant === "danger" ? "danger" : props.tone} size={size()}
      pill={props.pill} fullWidth={props.fullWidth} loading={props.loading} disabled={props.disabled} expanded={props.expanded}
      leadingIcon={props.leadingIcon ? workspaceIconName(props.leadingIcon) : undefined}
      trailingIcon={props.trailingIcon ? workspaceIconName(props.trailingIcon) : undefined}
      tooltip={resolveTooltip(props.tooltip, props.label)} accessibilityLabel={props.accessibilityLabel}
      buttonRef={props.buttonRef} hitSlop={touchSlop(controlHeight[size()], size() === "xs" ? 3 : undefined)}
      style={props.style} onPress={() => { dismissAllTooltips(); props.onPress(); }} />
  </UiTheme.Provider>;
}

export type IconButtonSize = ControlSize | "standard";
export type IconButtonTone = "default" | "neutral" | "danger";
export type IconButtonVariant = "annotation" | "fill" | "glass" | "outline" | "primary" | "quiet";

export interface IconButtonProps {
  icon: IconName;
  size?: IconButtonSize;
  surface?: ControlSurface;
  variant?: IconButtonVariant;
  shape?: "circle" | "square";
  tone?: IconButtonTone;
  /** A containing component can supply its own interaction size. */
  boxSize?: number;
  iconSize?: number;
  iconColor?: string;
  active?: boolean;
  loading?: boolean;
  disabled?: boolean;
  tooltip?: string | JSX.Element;
  accessibilityLabel?: string;
  testID?: string;
  expanded?: boolean;
  buttonRef?: (node: ViewRef) => void;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}

export function IconButton(props: IconButtonProps) {
  const size = () => props.size ?? "sm";
  const box = () => props.boxSize ?? designTokens.metrics.iconButton.size[size()];
  return <UiTheme.Provider value={controlAppearance(props.surface)}>
    <LibraryIconButton label={props.accessibilityLabel ?? ""} name={workspaceIconName(props.icon)}
      size={size()} boxSize={props.boxSize} iconSize={props.iconSize} iconColor={props.iconColor} shape={props.shape}
      variant={props.variant} tone={props.tone === "danger" ? "danger" : undefined} selected={props.active}
      loading={props.loading} disabled={props.disabled} expanded={props.expanded} testID={props.testID}
      buttonRef={node => { if (node) props.buttonRef?.(node); }}
      tooltip={resolveTooltip(props.tooltip)} hitSlop={touchSlop(box(), size() === "xs" ? 3 : undefined)}
      style={props.style} onPress={() => { dismissAllTooltips(); props.onPress(); }} />
  </UiTheme.Provider>;
}

// --- Config forms ---

/** A config page can measure its own viewport, independently of the shell. */
export const ConfigFormCompactContext = context<() => boolean>(compactLayout);
/** Join related read-only paragraphs into one selection inside settings. */
export const SettingsTextSelectionContext = context(false);
export const configInlineRowStyle = fieldInlineRowStyle;

export function configRowInset(compact: boolean): number {
  return fieldRowInset(compact, componentAppearance());
}

export interface ConfigSectionProps extends Omit<FormSectionProps, "description" | "compact" | "selectable"> {
  title: string;
  subtitle?: string;
}

export function ConfigSectionHeader(props: { title: string; description?: string; extra?: JSX.Element; inline?: boolean }) {
  return <UiTheme.Provider value={controlAppearance()}>
    <FormSectionHeader {...props} compact={ConfigFormCompactContext()()} selectable={SettingsTextSelectionContext()} />
  </UiTheme.Provider>;
}

export function ConfigSection(props: ConfigSectionProps) {
  return <UiTheme.Provider value={controlAppearance()}>
    <FormSection {...props} description={props.subtitle} compact={ConfigFormCompactContext()()} selectable={SettingsTextSelectionContext()} />
  </UiTheme.Provider>;
}

export type ConfigRowControlAlign = NonNullable<FieldRowProps["controlAlign"]>;
export type ConfigRowProps = Omit<FieldRowProps, "compact" | "selectable">;

export function ConfigRow(props: ConfigRowProps) {
  return <UiTheme.Provider value={controlAppearance()}>
    <FieldRow {...props} compact={ConfigFormCompactContext()()} selectable={SettingsTextSelectionContext()} />
  </UiTheme.Provider>;
}

export interface InlineFieldSaveGroupProps {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  placeholder?: string;
  /** Compact Save button label (defaults to `tr("common.save")`). */
  saveLabel?: string;
  /**
   * Explicit dirty state overriding the default `value.trim().length > 0`.
   * When dirty, the Save button illuminates with `saveVariant` (`"primary"` by default);
   * when pristine, it stays calm and subtly disabled.
   */
  dirty?: boolean;
  /** Allow pressing Save even when pristine/empty (default `false`). */
  allowEmptySave?: boolean;
  /** Unified height aligned to `controlHeight.sm` (28px, default) or `controlHeight.md` (32px). */
  size?: "sm" | "md";
  /** Highlight variant when dirty (default `"primary"`). */
  saveVariant?: "primary" | "accent";
  /**
   * Fixed outer width in px when standalone (default `280`). When placed inside
   * a `<ConfigRow controlWidth={...} controlAlign="stretch">` and omitted, fills
   * the row's rail width edge-to-edge.
   */
  width?: number;
  /** Uniform compact Save button minimum width in px (default `64`) so stacked rows align cleanly. */
  buttonWidth?: number;
  monospace?: boolean;
  masked?: boolean;
  error?: string;
  readonly?: boolean;
  disabled?: boolean;
  loading?: boolean;
  surface?: ControlSurface;
  inputAccessibilityLabel?: string;
  saveAccessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Laser-aligned `[InputBox (flex: 1)] [compact fixed-width Save button]` control
 * group for settings rows and inline forms. Locks stacked rows onto one crisp
 * right-hand vertical rail, highlights unmistakably when dirty, and saves on Enter.
 */
export function InlineFieldSaveGroup(props: InlineFieldSaveGroupProps) {
  const isDirty = () =>
    props.dirty !== undefined ? props.dirty : props.value.trim().length > 0;
  const canSave = () =>
    !props.disabled &&
    !props.readonly &&
    !props.loading &&
    (Boolean(props.allowEmptySave) || isDirty());

  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: props.error ? "flex-start" : "center",
          gap: 8,
          minWidth: 0,
          flex: FieldControlRail() && props.width === undefined ? 1 : undefined,
          flexShrink: FieldControlRail() && props.width === undefined ? 1 : 0,
          width:
            props.width !== undefined
              ? props.width
              : FieldControlRail()
                ? "100%"
                : 280,
          maxWidth: "100%",
        },
        props.style,
      ]}
    >
      <InputBox
        size={props.size ?? "sm"}
        value={props.value}
        placeholder={props.placeholder}
        monospace={props.monospace}
        masked={props.masked}
        error={props.error}
        readonly={props.readonly}
        disabled={props.disabled}
        surface={props.surface}
        accessibilityLabel={props.inputAccessibilityLabel}
        style={{ flex: 1, minWidth: 0 }}
        onChange={props.onChange}
        onSubmit={() => {
          if (canSave()) props.onSave();
        }}
      />
      <Button
        label={props.saveLabel ?? tr("common.save")}
        variant={isDirty() && !props.disabled && !props.readonly ? (props.saveVariant ?? "primary") : "secondary"}
        size={props.size ?? "sm"}
        surface={props.surface}
        loading={props.loading}
        disabled={!canSave()}
        accessibilityLabel={props.saveAccessibilityLabel}
        style={{ minWidth: props.buttonWidth ?? 64 }}
        onPress={() => {
          if (canSave()) props.onSave();
        }}
      />
    </View>
  );
}

export interface KbdHintProps {
  keys: string;
  surface?: ControlSurface;
}

export function KbdHint(props: KbdHintProps) {
  return <UiTheme.Provider value={controlAppearance(props.surface)}>
    <LibraryKeyHint label={props.keys} />
  </UiTheme.Provider>;
}

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";
export type BadgeSize = "xs" | "sm";

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  size?: BadgeSize;
  surface?: ControlSurface;
  pill?: boolean;
  /** Force a hairline border even on neutral metadata tags (default: borderless for neutral). */
  bordered?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Badge(props: BadgeProps) {
  return <UiTheme.Provider value={controlAppearance(props.surface)}>
    <LibraryStatusPill label={props.label} tone={props.tone} compact={props.size === "xs"}
      shape={props.pill ? "pill" : "rounded"} bordered={props.bordered} accessibilityLabel={props.accessibilityLabel}
      labelStyle={{ fontVariant: ["tabular-nums"] }} style={props.style} />
  </UiTheme.Provider>;
}

interface SplitHandleProps extends Omit<LibrarySplitHandleProps, "seamColor" | "hoverColor" | "activeColor"> {
  surface?: ControlSurface;
}

export { splitDragging } from "../../../../design-system/packages/nsh-ui/src/navigation";

export function SplitHandle(props: SplitHandleProps) {
  const chrome = () => props.surface === "chrome";
  return <UiTheme.Provider value={controlAppearance(props.surface)}>
    <LibrarySplitHandle {...props} seamColor={chrome() ? palette().chromeBorder : palette().borderSubtle}
      hoverColor={chrome() ? palette().chromeBorder : palette().borderStrong}
      activeColor={chrome() ? palette().chromeAccent : palette().accent} />
  </UiTheme.Provider>;
}

// --- Compatibility exports refined for OpenBitFun Tauri aesthetics ---

export type ActionButtonVariant = "primary" | "accent" | "secondary" | "ghost" | "danger";
export type ActionButtonSize = ControlSize;

export interface ActionButtonProps {
  label: string;
  variant?: ActionButtonVariant;
  size?: ActionButtonSize;
  surface?: ControlSurface;
  fullWidth?: boolean;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  tooltip?: string | JSX.Element;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}

export function ActionButton(props: ActionButtonProps) {
  return (
    <Button
      label={props.label}
      variant={props.variant ?? "secondary"}
      size={props.size ?? "md"}
      surface={props.surface}
      fullWidth={props.fullWidth}
      leadingIcon={props.leadingIcon}
      trailingIcon={props.trailingIcon}
      loading={props.loading}
      disabled={props.disabled}
      tooltip={props.tooltip}
      accessibilityLabel={props.accessibilityLabel}
      style={props.style}
      onPress={props.onPress}
    />
  );
}

export type SemanticTone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface PillChipProps {
  label: string;
  active?: boolean;
  disabled?: boolean;
  badge?: string | number;
  icon?: IconName;
  tone?: SemanticTone | (string & {});
  maxWidth?: number;
  accessibilityLabel?: string;
  onPress?: () => void;
}

function pillColors(active: boolean, tone?: string): { bg: string; border: string; fg: string } {
  if (active) {
    return { bg: palette().accentSoft, border: palette().accentBorder, fg: palette().accent };
  }
  if (tone === "accent") {
    return { bg: palette().accentSoft, border: palette().accentBorder, fg: palette().accent };
  }
  if (tone === "success") {
    return { bg: palette().successSoft, border: palette().successBorder, fg: palette().success };
  }
  if (tone === "warning") {
    return { bg: palette().warningSoft, border: palette().warningBorder, fg: palette().warning };
  }
  if (tone === "danger") {
    return { bg: palette().dangerSoft, border: palette().dangerBorder, fg: palette().danger };
  }
  if (tone && tone !== "neutral") {
    return { bg: palette().panelRaised, border: palette().border, fg: tone };
  }
  return { bg: palette().panelRaised, border: palette().border, fg: palette().textSecondary };
}

export function PillChip(props: PillChipProps) {
  return (
    <View
      role={props.onPress ? "button" : undefined}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={
        props.active !== undefined || props.disabled !== undefined
          ? {
              selected: props.active !== undefined ? Boolean(props.active) : undefined,
              disabled: props.disabled !== undefined ? Boolean(props.disabled) : undefined,
            }
          : undefined
      }
      onPress={
        props.onPress
          ? () => {
              if (!props.disabled) props.onPress?.();
            }
          : undefined
      }
      hitSlop={props.onPress ? touchSlop(24) : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexShrink: 0,
        maxWidth: props.maxWidth ?? "100%",
        gap: space.chip,
        paddingHorizontal: space.sm,
        paddingVertical: space.xs,
        borderRadius: radii.pill,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: pillColors(Boolean(props.active), props.tone).border,
        backgroundColor: pillColors(Boolean(props.active), props.tone).bg,
        cursor: props.onPress ? (props.disabled ? "not-allowed" : "pointer") : "default",
        userSelect: "none",
        ...(props.onPress ? pressTransition(MOTION_DURATION.fast) : paintTransition(MOTION_DURATION.fast)),
      }}
      hoverStyle={
        props.onPress
          ? {
              backgroundColor: props.active ? palette().accentSoft : palette().panelHover,
              borderColor: props.active ? palette().accent : palette().borderStrong,
            }
          : undefined
      }
      activeStyle={props.onPress ? tactileActiveStyle(0.97) : undefined}
      focusVisibleStyle={props.onPress ? focusRingStyle() : undefined}
      disabledStyle={{ opacity: 0.45 }}
    >
      <If when={props.icon ?? ""}>
        {iconName => (
          <Icon
            name={iconName() as IconName}
            size={12}
            color={pillColors(Boolean(props.active), props.tone).fg}
          />
        )}
      </If>
      <Text
        style={{
          flexShrink: 1,
          minWidth: 0,
          color: pillColors(Boolean(props.active), props.tone).fg,
          fontSize: textSize(12),
          fontWeight: props.active ? "600" : "500",
          lineHeight: textLineHeight(12, 1.32),
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {props.label}
      </Text>
      <If when={props.badge !== undefined && props.badge !== null ? String(props.badge) : ""}>
        {badgeText => (
          <View
            style={{
              flexShrink: 0,
              paddingHorizontal: 5,
              paddingVertical: 1,
              borderRadius: radii.pill,
              backgroundColor: props.active ? palette().actionSolid : palette().panelRaised,
            }}
          >
            <Text
              style={{
                color: props.active ? palette().actionSolidFg : palette().textMuted,
                fontSize: textSize(11),
                fontWeight: "600",
                fontVariant: ["tabular-nums"],
                lineHeight: textLineHeight(11, 1.3),
                numberOfLines: 1,
              }}
            >
              {badgeText()}
            </Text>
          </View>
        )}
      </If>
    </View>
  );
}

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: string;
  badge?: string | number;
  icon?: IconName;
  accessibilityLabel?: string;
  /** The selected option's text says what it means (Allow / Ask / Deny); plain text otherwise. */
  tone?: "accent" | "warning" | "danger";
}

export interface SegmentedTabsProps<T extends string> {
  options: ReadonlyArray<SegmentedTabOption<T>>;
  value: T;
  /** 24 (`xs`, inline toolbars), 28 (`sm`) or 32 (`md`, default) high. */
  size?: "xs" | "sm" | "md";
  /** Options share the row's width equally (a mode switch filling its column). */
  fill?: boolean;
  /** When inside a horizontal `<Scroll>`, keep each tab at its intrinsic width instead of truncating. */
  scrollable?: boolean;
  wrap?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  interaction?: "tabs" | "buttons";
  style?: StyleProp<ViewStyle>;
  onChange: (value: T) => void;
}

export function SegmentedTabs<T extends string>(props: SegmentedTabsProps<T>) {
  return <UiTheme.Provider value={controlAppearance()}>
    <SegmentedControl<T> label={props.accessibilityLabel} size={props.size ?? "md"} value={props.value}
      options={props.options.map(option => ({ ...option, icon: option.icon && workspaceIconName(option.icon),
        ariaLabel: option.accessibilityLabel }))} onValueChange={props.onChange}
      disabled={props.disabled} interaction={props.interaction} fill={props.fill} scrollable={props.scrollable} wrap={props.wrap}
      minHeight={props.wrap && compactLayout() ? layout.touchTarget : undefined}
      hitArea={height => touchSlop(height)} style={props.style} />
  </UiTheme.Provider>;
}

export interface UnderlineTabsProps<T extends string> {
  options: ReadonlyArray<SegmentedTabOption<T>>;
  value: T;
  size?: "sm" | "md";
  scrollable?: boolean;
  /** Optional trailing content rendered cleanly on the right of the tab baseline. */
  extra?: JSX.Element;
  style?: StyleProp<ViewStyle>;
  onChange: (value: T) => void;
}

/**
 * Clean editorial underline tab strip resting on a single hairline divider
 * (Linear / Raycast / Claude style): zero boxed pill chrome, crisp 2px active bar.
 */
export function UnderlineTabs<T extends string>(props: UnderlineTabsProps<T>) {
  const isSm = () => (props.size ?? "md") === "sm";
  const frames = signal<Record<string, CapsuleFrame>>({});
  const measured = () => Boolean(frames()[props.value]);
  return (
    <View
      style={[
        {
          width: props.scrollable ? undefined : "100%",
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: space.md,
          borderBottomWidth: 1,
          borderColor: palette().borderSubtle,
        },
        props.style,
      ]}
    >
      <Tabs orientation="horizontal"
        style={{
          position: "relative",
          flexDirection: "row",
          alignItems: "center",
          flexShrink: props.scrollable ? 0 : 1,
          minWidth: 0,
          gap: isSm() ? space.lg : space.xl,
        }}
      >
        <SelectionCapsule
          mode="underline"
          value={() => props.value}
          frames={frames}
          style={() => ({
            borderRadius: radii.pill,
            backgroundColor: palette().text,
          })}
        />
        <Each of={props.options} key={option => option.value}>
          {option => {
            const active = () => option().value === props.value;
            return (
              <Tab
                hitSlop={touchSlop(controlHeight.sm)}
                accessibilityLabel={option().accessibilityLabel}
                selected={active()}
                onPress={() => props.onChange(option().value)}
                onLayout={event => {
                  const x = event.bounds.origin.x;
                  const y = event.bounds.origin.y;
                  const width = event.bounds.size.width;
                  const h = event.bounds.size.height;
                  const held = frames()[option().value];
                  if (held && held.x === x && held.y === y && held.width === width && held.height === h) return;
                  frames.update(all => ({ ...all, [option().value]: { x, y, width, height: h } }));
                }}
                style={{
                  position: "relative",
                  flexDirection: "row",
                  alignItems: "center",
                  flexShrink: props.scrollable ? 0 : 1,
                  minWidth: 0,
                  gap: space.xs,
                  paddingTop: space.xs,
                  paddingBottom: isSm() ? 9 : 10,
                  cursor: "pointer",
                  userSelect: "none",
                  ...pressTransition(MOTION_DURATION.fast),
                }}
                hoverStyle={{ opacity: 0.92 }}
                activeStyle={tactileActiveStyle(0.98)}
                focusVisibleStyle={focusRingStyle()}
              >
                <If when={option().icon ?? ""}>
                  {iconName => (
                    <Icon
                      name={iconName() as IconName}
                      size={isSm() ? 13 : 14}
                      color={active() ? palette().text : palette().textMuted}
                    />
                  )}
                </If>
                <Text
                  style={{
                    flexShrink: props.scrollable ? 0 : 1,
                    minWidth: 0,
                    color: active() ? palette().text : palette().textMuted,
                    fontSize: textSize(isSm() ? 13 : 14),
                    fontWeight: active() ? "600" : "500",
                    lineHeight: textLineHeight(isSm() ? 13 : 14, 1.3),
                    numberOfLines: 1,
                    textOverflow: props.scrollable ? undefined : "ellipsis",
                  }}
                >
                  {option().label}
                </Text>
                <If
                  when={
                    option().badge !== undefined && option().badge !== null
                      ? String(option().badge)
                      : ""
                  }
                >
                  {badgeText => (
                    <Text
                      style={{
                        flexShrink: 0,
                        color: active() ? palette().textSecondary : palette().textMuted,
                        fontSize: textSize(11),
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                        lineHeight: textLineHeight(11, 1.24),
                      }}
                    >
                      {badgeText()}
                    </Text>
                  )}
                </If>
                <If when={active() && !measured()}>
                  <View
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      bottom: -1,
                      height: 2,
                      borderRadius: radii.pill,
                      backgroundColor: palette().text,
                      pointerEvents: "none",
                    }}
                  />
                </If>
              </Tab>
            );
          }}
        </Each>
      </Tabs>
      <If when={Boolean(props.extra)}>
        <View style={{ flexShrink: 0, paddingBottom: space.xs }}>{props.extra}</View>
      </If>
    </View>
  );
}

export interface ToggleSwitchProps {
  value?: boolean;
  checked?: boolean;
  label?: string;
  accessibilityLabel?: string;
  accessibilityDescription?: string;
  testID?: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

export function ToggleSwitch(props: ToggleSwitchProps) {
  const metrics = designTokens.metrics.switch;
  const isChecked = () => Boolean(props.value ?? props.checked);
  const disabledOpacity = () => designControlColors()?.disabledOpacity ?? 0.48;
  const trackColor = () => {
    const colors = designControlColors();
    return isChecked() ? colors?.switchTrackChecked ?? palette().switchOn
      : colors?.switchTrack ?? palette().toggleTrackOff;
  };
  const thumbColor = () => designControlColors()?.switchThumb
    ?? (isChecked() ? isLightAppearance() ? palette().panelRaised : palette().text : palette().toggleThumbOff);
  return (
    <SharedSwitch
      value={isChecked()}
      label={props.label}
      testID={props.testID}
      disabled={props.disabled}
      hitSlop={touchSlop(metrics.trackHeight, props.label ? undefined : 4)}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityDescription={props.accessibilityDescription}
      onChange={props.onChange}
      metrics={metrics}
      radius={radii.pill}
      gap={space.sm}
      trackColor={trackColor()}
      thumbColor={thumbColor()}
      style={pressTransition(MOTION_DURATION.fast)}
      trackStyle={paintTransition(MOTION_DURATION.fast)}
      thumbStyle={{ transitionProperty: "transform", transitionDuration: MOTION_DURATION.fast, transitionTimingFunction: MOTION_EASE_STANDARD }}
      labelStyle={textStyle("label")}
      focusVisibleStyle={focusRingStyle()}
      disabledOpacity={disabledOpacity()}
    />
  );
}

export interface SectionCardProps {
  title?: string;
  subtitle?: string;
  right?: JSX.Element;
  trailing?: JSX.Element;
  children?: JSX.Element;
  style?: StyleProp<ViewStyle>;
}

export function SectionCard(props: SectionCardProps) {
  return (
    <View
      style={[
        {
          borderRadius: radii.lg,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().panelRaised,
          boxShadow: elevationShadow(0),
          padding: 16,
          gap: 14,
        },
        props.style,
      ]}
    >
      <If when={Boolean(props.title || props.subtitle || props.right || props.trailing)}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <If when={props.title ?? ""}>
              {titleText => (
                <Text
                  style={{
                    color: palette().text,
                    fontSize: textSize(14),
                    fontWeight: "600",
                    letterSpacing: textTracking(14),
                    fontVariant: ["tabular-nums"],
                    lineHeight: textLineHeight(14, 1.3),
                  }}
                >
                  {titleText()}
                </Text>
              )}
            </If>
            <If when={props.subtitle ?? ""}>
              {subtitleText => (
                <Text
                  style={{
                    color: palette().textMuted,
                    fontSize: textSize(12),
                    lineHeight: textLineHeight(12, 1.44),
                  }}
                >
                  {subtitleText()}
                </Text>
              )}
            </If>
          </View>
          <If when={Boolean(props.right || props.trailing)}>
            <View style={{ flexShrink: 0 }}>{props.right ?? props.trailing}</View>
          </If>
        </View>
      </If>
      {props.children}
    </View>
  );
}

export type StatusDotKind = "accent" | "warning" | "danger" | "success" | "muted";

/** `solid` fills the dot; `ring` is a 1.5 outline (idle, stopped); `half` is the ring with its left half filled (needs you). */
export type StatusDotVariant = "solid" | "ring" | "half";

export interface StatusDotProps {
  kind?: StatusDotKind;
  size?: number;
  /** The working pulse: the dot itself breathes (`pulse`, 1600 ms). */
  pulse?: boolean;
  variant?: StatusDotVariant;
  surface?: ControlSurface;
  accessibilityLabel?: string;
  testID?: string;
}

function dotColor(kind: StatusDotKind, surface: ControlSurface = "canvas"): string {
  if (kind === "success") return palette().success;
  if (kind === "warning") return palette().warning;
  if (kind === "danger") return palette().danger;
  if (kind === "muted") {
    return surface === "chrome" ? palette().chromeTextMuted : palette().textMuted;
  }
  return surfaceWorkingColor(surface);
}

const DOT_RING_WIDTH = 1.5;

/**
 * A state dot (visual spec §2.4). The pulse replaced the old `ping` ripple:
 * the dot breathes in place and never grows past its box.
 */
export function StatusDot(props: StatusDotProps) {
  const size = () => props.size ?? 6;
  const color = () => dotColor(props.kind ?? "accent", props.surface ?? SurfaceContext());
  const variant = () => props.variant ?? "solid";
  const pulsing = () => Boolean(props.pulse);
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      style={{
        boxSizing: "border-box",
        width: size(),
        height: size(),
        flexShrink: 0,
        overflow: "hidden",
        borderRadius: radii.pill,
        borderWidth: variant() === "solid" ? 0 : DOT_RING_WIDTH,
        borderColor: color(),
        backgroundColor: variant() === "solid" ? color() : "transparent",
        flexDirection: "row",
        animationName: pulsing() ? "pulse" : "none",
        animationDuration: motionTiming.pulse,
        animationTimingFunction: "ease-in-out",
        animationIterationCount: pulsing() ? "infinite" : 1,
      }}
    >
      <If when={variant() === "half"}>
        <View style={{ width: "50%", height: "100%", backgroundColor: color() }} />
      </If>
    </View>
  );
}

export type StatusPillKind = "neutral" | "accent" | "success" | "warning" | "danger";

export interface StatusPillProps {
  label: string;
  kind?: StatusPillKind;
  size?: BadgeSize;
  pulse?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function StatusPill(props: StatusPillProps) {
  return <UiTheme.Provider value={controlAppearance()}>
    <LibraryStatusPill label={props.label} tone={props.kind} compact={props.size === "xs"} style={props.style}
      labelStyle={{ fontVariant: ["tabular-nums"] }} leading={<StatusDot size={props.size === "xs" ? 5 : 5.5}
        kind={props.kind === "neutral" ? "muted" : (props.kind ?? "muted")} pulse={props.pulse} />} />
  </UiTheme.Provider>;
}

export type AvatarStatus = "online" | "busy" | "running" | "idle" | "offline" | "error";

export interface AgentAvatarProps {
  label: string;
  emoji?: string;
  size?: number;
  status?: AvatarStatus | (string & {});
  ringColor?: string;
}

export function AgentAvatar(props: AgentAvatarProps) {
  return (
    <BotCharacter
      seed={props.label}
      size={props.size ?? 34}
      status={props.status}
      ringColor={props.ringColor}
    />
  );
}

export interface TapOptionRowProps {
  label: string;
  detail?: string;
  selected?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}

export function TapOptionRow(props: TapOptionRowProps) {
  return (
    <View
      role="button"
      hitSlop={touchSlop(36)}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={
        props.selected !== undefined ? { selected: Boolean(props.selected) } : undefined
      }
      onPress={props.onPress}
      style={{
        flexDirection: "row",
        alignItems: props.detail ? "flex-start" : "center",
        gap: space.sm,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        borderRadius: radii.md,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: props.selected ? palette().accentBorder : palette().border,
        backgroundColor: props.selected ? palette().accentSoft : palette().surfaceSubtle,
        cursor: "pointer",
        userSelect: "none",
        ...pressTransition(MOTION_DURATION.fast),
      }}
      hoverStyle={{
        backgroundColor: props.selected ? palette().accentSoft : palette().panelHover,
        borderColor: props.selected ? palette().accent : palette().borderStrong,
      }}
      activeStyle={tactileActiveStyle(0.99, {
        backgroundColor: props.selected ? palette().accentSoft : palette().panelHover,
      })}
      focusVisibleStyle={focusRingStyle()}
    >
      <View style={{ flex: 1, minWidth: 0, gap: space.hair }}>
        <Text
          style={{
            color: palette().text,
            fontSize: textSize(13),
            fontWeight: props.selected ? "600" : "500",
            lineHeight: textLineHeight(13, 1.38),
          }}
        >
          {props.label}
        </Text>
        <If when={props.detail ?? ""}>
          {detailText => (
            <Text
              style={{
                color: palette().textMuted,
                fontSize: textSize(12),
                lineHeight: textLineHeight(12, 1.42),
              }}
            >
              {detailText()}
            </Text>
          )}
        </If>
      </View>
      <If when={Boolean(props.selected)}>
        <View style={{ flexShrink: 0, marginTop: props.detail ? 2 : 0 }}>
          <Icon name="check" size={14} color={palette().accent} />
        </View>
      </If>
    </View>
  );
}

export interface FloatingPillProps {
  children?: JSX.Element;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function FloatingPill(props: FloatingPillProps) {
  return (
    <View
      role={props.onPress ? "button" : undefined}
      hitSlop={props.onPress ? touchSlop(28) : undefined}
      accessibilityLabel={props.accessibilityLabel}
      onPress={props.onPress}
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          maxWidth: "100%",
          gap: space.sm,
          paddingHorizontal: space.md,
          paddingVertical: space.xs,
          borderRadius: radii.pill,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: palette().borderStrong,
          backgroundColor: palette().popoverBg,
          boxShadow: elevationShadow(2),
          cursor: props.onPress ? "pointer" : "default",
          userSelect: props.onPress ? "none" : undefined,
          ...(props.onPress ? pressTransition(MOTION_DURATION.fast) : paintTransition(MOTION_DURATION.fast)),
        },
        props.style,
      ]}
      hoverStyle={
        props.onPress
          ? {
              borderColor: palette().borderFocus,
              backgroundColor: palette().panelHover,
            }
          : undefined
      }
      activeStyle={props.onPress ? tactileActiveStyle(0.97) : undefined}
      focusVisibleStyle={props.onPress ? focusRingStyle() : undefined}
    >
      {props.children}
    </View>
  );
}

export type IconCircleVariant = "primary" | "subtle" | "solid" | "accent" | "warm" | "ghost";

export interface IconCircleButtonProps {
  icon: IconName;
  size?: number;
  iconSize?: number;
  variant?: IconCircleVariant;
  disabled?: boolean;
  tooltip?: string | JSX.Element;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}

function circleBg(variant: IconCircleVariant): string {
  if (variant === "primary") return palette().actionPrimaryBg;
  if (variant === "solid") return palette().actionPrimaryBg;
  if (variant === "accent") return palette().actionSolid;
  if (variant === "warm") return palette().brandWarm;
  if (variant === "ghost") return "transparent";
  return palette().buttonSecondaryBg;
}

function circleHoverBg(variant: IconCircleVariant): string {
  if (variant === "primary") return palette().actionPrimaryHover;
  if (variant === "solid") return palette().actionPrimaryHover;
  if (variant === "accent") return palette().actionSolidHover;
  if (variant === "warm") return palette().brandWarm;
  if (variant === "ghost") return palette().surfaceSubtle;
  return palette().buttonSecondaryHover;
}

function circleBorder(variant: IconCircleVariant): string {
  if (variant === "primary") return palette().actionPrimaryBorder;
  if (variant === "solid") return palette().actionPrimaryBorder;
  if (variant === "accent") return "transparent";
  if (variant === "warm") return palette().brandWarm;
  if (variant === "ghost") return "transparent";
  return palette().border;
}

function circleIconColor(variant: IconCircleVariant): string {
  if (variant === "primary") return palette().actionPrimaryFg;
  if (variant === "solid") return palette().actionPrimaryFg;
  if (variant === "accent") return palette().actionSolidFg;
  if (variant === "warm") return palette().brandWarmFg;
  return palette().textSecondary;
}

export function IconCircleButton(props: IconCircleButtonProps) {
  return (
    <View
      role="button"
      disabled={props.disabled}
      hitSlop={touchSlop(props.size ?? 30, (props.size ?? 30) < 26 ? 4 : undefined)}
      tooltip={resolveTooltip(props.tooltip)}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: Boolean(props.disabled) }}
      onPress={() => {
        if (!props.disabled) props.onPress();
      }}
      style={[
        {
          boxSizing: "border-box",
          width: props.size ?? 30,
          height: props.size ?? 30,
          flexShrink: 0,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: circleBorder(props.variant ?? "subtle"),
          backgroundColor: circleBg(props.variant ?? "subtle"),
          alignItems: "center",
          justifyContent: "center",
          cursor: props.disabled ? "not-allowed" : "pointer",
          userSelect: "none",
          ...pressTransition(MOTION_DURATION.fast),
        },
        props.style,
      ]}
      hoverStyle={{
        backgroundColor: circleHoverBg(props.variant ?? "subtle"),
        borderColor:
          (props.variant ?? "subtle") === "primary" ||
          (props.variant ?? "subtle") === "solid" ||
          (props.variant ?? "subtle") === "accent" ||
          (props.variant ?? "subtle") === "warm" ||
          (props.variant ?? "subtle") === "ghost"
            ? circleBorder(props.variant ?? "subtle")
            : palette().borderStrong,
        opacity: (props.variant ?? "subtle") === "warm" ? 0.92 : 1,
      }}
      activeStyle={tactileActiveStyle(0.96)}
      focusVisibleStyle={focusRingStyle()}
      disabledStyle={{ opacity: (props.variant ?? "subtle") === "primary" ? 0.34 : 0.44 }}
    >
      <Icon
        name={props.icon}
        size={props.iconSize ?? 15}
        color={circleIconColor(props.variant ?? "subtle")}
      />
    </View>
  );
}


export interface EmptyStateCardProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  /** A ready-made action in place of `actionLabel` (`StudioEmpty`'s). */
  action?: JSX.Element;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The empty state (visual spec §3): centered and never boxed. Icon 28
 * `textMuted`, 12, title 16/600, 4, body 13/20 `textSecondary` (max 360), 16,
 * one md button.
 */
export function EmptyStateCard(props: EmptyStateCardProps) {
  return (
    <View
      accessibilityLabel={props.accessibilityLabel}
      style={[
        {
          paddingHorizontal: space.xxl,
          paddingVertical: space.x3l,
          alignItems: "center",
          justifyContent: "center",
        },
        props.style,
      ]}
    >
      <If when={props.icon ?? ""}>
        {iconName => (
          <View style={{ marginBottom: space.md }}>
            <Icon name={iconName() as IconName} size={28} color={palette().textMuted} />
          </View>
        )}
      </If>
      <Text
        style={{
          color: palette().text,
          fontSize: textSize(16),
          fontWeight: "600",
          letterSpacing: textTracking(16),
          textAlign: "center",
          lineHeight: textLineHeight(16, 22 / 16),
        }}
      >
        {props.title}
      </Text>
      <If when={props.subtitle ?? ""}>
        {subtitleText => (
          <Text
            style={{
              marginTop: space.xs,
              color: palette().textSecondary,
              fontSize: textSize(13),
              textAlign: "center",
              maxWidth: 360,
              lineHeight: textLineHeight(13, 20 / 13),
            }}
          >
            {subtitleText()}
          </Text>
        )}
      </If>
      <If when={props.actionLabel && props.onAction ? props.actionLabel : ""}>
        {labelText => (
          <View style={{ marginTop: space.lg }}>
            <Button
              label={labelText()}
              variant="secondary"
              size="md"
              onPress={() => props.onAction?.()}
            />
          </View>
        )}
      </If>
      <If when={Boolean(props.action)}>
        <View style={{ marginTop: space.lg }}>{props.action}</View>
      </If>
    </View>
  );
}

export interface InlineConfirmBarProps {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function InlineConfirmBar(props: InlineConfirmBarProps) {
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: radii.md,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: props.danger ? palette().dangerBorder : palette().warningBorder,
        backgroundColor: props.danger ? palette().dangerSoft : palette().warningSoft,
      }}
    >
      <Text
        style={{
          flex: 1,
          minWidth: 140,
          color: palette().text,
          fontSize: textSize(12),
          fontWeight: "500",
          lineHeight: textLineHeight(12, 1.42),
        }}
      >
        {props.message}
      </Text>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexShrink: 0,
          gap: 6,
          marginLeft: "auto",
        }}
      >
        <Button
          label={props.cancelLabel ?? tr("common.cancel")}
          variant="ghost"
          size="sm"
          onPress={props.onCancel}
        />
        <Button
          label={props.confirmLabel ?? tr("common.confirm")}
          variant={props.danger ? "danger" : "primary"}
          size="sm"
          onPress={props.onConfirm}
        />
      </View>
    </View>
  );
}

export interface InlineDeleteConfirmProps {
  /** Controlled confirming state; omit to manage state locally. */
  confirming?: boolean;
  onConfirmingChange?: (next: boolean) => void;
  /** Custom idle trigger (receives `startConfirm`); if omitted renders a danger/ghost Button or IconButton. */
  trigger?: (startConfirm: () => void) => JSX.Element;
  label?: string;
  icon?: IconName;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  tooltip?: string;
  accessibilityLabel?: string;
  confirmAccessibilityLabel?: string;
  cancelAccessibilityLabel?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
}

/**
 * In-place delete secondary confirmation: transforms the delete button at its
 * exact location into a compact "Cancel | Confirm" control without opening a
 * detached popup or banner.
 */
export function InlineDeleteConfirm(props: InlineDeleteConfirmProps) {
  const localConfirming = signal(false);
  const isConfirming = () => (props.confirming !== undefined ? props.confirming : localConfirming());
  const setConfirming = (next: boolean) => {
    if (props.confirming === undefined) localConfirming.set(next);
    props.onConfirmingChange?.(next);
  };
  const controlH = () => {
    if (compactLayout()) return layout.touchTarget;
    if (props.size === "xs") return 24;
    if (props.size === "md") return controlHeight.md;
    return controlHeight.sm;
  };
  return (
    <If
      when={isConfirming()}
      else={
        props.trigger ? (
          props.trigger(() => {
            if (!props.disabled && !props.loading) setConfirming(true);
          })
        ) : props.label ? (
          <Button
            label={props.label}
            leadingIcon={props.icon}
            variant={props.variant ?? "danger"}
            size={props.size ?? "sm"}
            disabled={props.disabled}
            loading={props.loading}
            accessibilityLabel={props.accessibilityLabel}
            onPress={() => setConfirming(true)}
          />
        ) : (
          <IconButton
            icon={props.icon ?? "trash"}
            size={props.size === "md" ? "md" : props.size === "xs" ? "xs" : "sm"}
            tone="danger"
            disabled={props.disabled}
            tooltip={props.tooltip}
            accessibilityLabel={props.accessibilityLabel}
            onPress={() => setConfirming(true)}
          />
        )
      }
    >
      <View
        accessibilityLabel={
          props.accessibilityLabel ? `${props.accessibilityLabel}-inline-confirm` : "delete-inline-confirm"
        }
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexShrink: 0,
          height: controlH(),
          paddingHorizontal: 2,
          gap: 3,
          borderRadius: radii.md,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: palette().dangerBorder,
          backgroundColor: palette().dangerSoft,
        }}
      >
        <View
          role="button"
          accessibilityLabel={
            props.cancelAccessibilityLabel ??
            (props.accessibilityLabel ? `${props.accessibilityLabel}-cancel` : "delete-inline-cancel")
          }
          onPress={() => setConfirming(false)}
          style={{
            height: Math.max(20, controlH() - 6),
            paddingHorizontal: space.sm,
            borderRadius: radii.sm,
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            userSelect: "none",
            ...pressTransition(MOTION_DURATION.fast),
          }}
          hoverStyle={{ backgroundColor: palette().panelHover }}
          activeStyle={tactileActiveStyle(0.96)}
          focusVisibleStyle={{ ...focusRingStyle(), outlineOffset: -1 }}
        >
          <Text
            style={{
              color: palette().text,
              fontSize: textSize(12),
              lineHeight: textLineHeight(12, 1.2),
              fontWeight: "500",
            }}
          >
            {props.cancelLabel ?? tr("common.cancel")}
          </Text>
        </View>
        <View style={{ width: 1, height: 12, backgroundColor: palette().borderSubtle }} />
        <View
          role="button"
          accessibilityLabel={
            props.confirmAccessibilityLabel ??
            (props.accessibilityLabel ? `${props.accessibilityLabel}-confirm` : "delete-inline-confirm-ok")
          }
          onPress={() => {
            setConfirming(false);
            props.onConfirm();
          }}
          style={{
            height: Math.max(20, controlH() - 6),
            paddingHorizontal: space.sm,
            borderRadius: radii.sm,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette().danger,
            cursor: "pointer",
            userSelect: "none",
            ...pressTransition(MOTION_DURATION.fast),
          }}
          hoverStyle={{ opacity: 0.92 }}
          activeStyle={tactileActiveStyle(0.96)}
          focusVisibleStyle={{ ...focusRingStyle(), outlineOffset: -1 }}
        >
          <Text
            style={{
              color: palette().actionPrimaryFg,
              fontSize: textSize(12),
              lineHeight: textLineHeight(12, 1.2),
              fontWeight: "600",
            }}
          >
            {props.confirmLabel ?? tr("common.confirm")}
          </Text>
        </View>
      </View>
    </If>
  );
}

// --- Canonical Input & Search Primitives (`TextField`, `InputBox`, `SearchField`) ---

export type InputSize = "sm" | "md" | "lg";

export interface TextFieldProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (text: string) => void;
  onKeyPress?: (e: { key: string }) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onCompositionChange?: (composing: boolean) => void;
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  size?: InputSize;
  /** Exact baseline for an editable typography preview. */
  fontSize?: number;
  /** `"soft"` uses a calm borderless filled surface (ideal inside modals). */
  variant?: "default" | "soft";
  leadingIcon?: IconName;
  trailing?: JSX.Element;
  clearable?: boolean;
  clearLabel?: string;
  multiline?: boolean;
  minHeight?: number;
  monospace?: boolean;
  masked?: boolean;
  readonly?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** What the field holds, for the phone keyboard and autofill. */
  content?: "email" | "one-time-code" | "number";
  surface?: ControlSurface;
  accessibilityLabel?: string;
  accessibilityDescription?: string;
  testID?: string;
  inputRef?: InputRef | ((node: InputRef) => void);
  style?: StyleProp<ViewStyle>;
}

/**
 * Canonical rounded text field aligned to `controlHeight`, with calm recessed
 * depth, hairline border, soft accent focus glow, explicit reactive text &
 * placeholder colors, optional leading icon, trailing slot, and clear action.
 */
export function TextField(props: TextFieldProps) {
  // Inside a dialog: report edits, take the first focus, and let Return run the dialog's action.
  const modalForm = ModalFormContext();
  let composing = false;
  const setComposing = (active: boolean) => {
    if (composing === active) return;
    composing = active;
    props.onCompositionChange?.(active);
  };
  cleanup(() => setComposing(false));
  const editable = !props.readonly && !props.disabled;
  const autoFocus = props.autoFocus
    ? (modalForm?.claimAutoFocus(), true)
    : editable && modalForm
      ? modalForm.claimAutoFocus()
      : false;
  const fieldHeight = () => {
    const base = controlHeight[props.size ?? "md"];
    return compactLayout() ? Math.max(base, 36) : base;
  };
  const inputFontSize = () => {
    if (props.fontSize !== undefined) return props.fontSize;
    const base = textSize(props.monospace ? designTokens.typography.mono.size : designTokens.typography.label.size);
    return compactLayout() ? Math.max(16, base) : base;
  };
  const colors = designControlColors;
  const chrome = () => props.surface === "chrome";
  const placeholderColor = () => chrome() ? palette().chromeTextMuted : colors()?.fieldPlaceholder ?? palette().textMuted;
  return (
    <UiTheme.Provider value={controlAppearance(props.surface)}>
    <View style={[{ gap: space.sm, minWidth: 0 }, props.style]}>
      <If when={props.label ?? ""}>
        {labelText => (
          <Text style={textStyle("label", { color: chrome() ? palette().chromeText : palette().text })}>
            {labelText()}
          </Text>
        )}
      </If>
      <FieldSurface appearance={props.variant === "soft" ? "soft" : "field"} disabled={props.disabled} invalid={Boolean(props.error)}
        style={{
          height: props.multiline ? undefined : fieldHeight(),
          minHeight: props.multiline ? props.minHeight ?? 84 : fieldHeight(),
          alignItems: props.multiline ? "flex-start" : "center",
          paddingVertical: props.multiline ? space.sm : 0,
        }}
      >
        <If when={props.leadingIcon ?? ""}>
          {iconName => (
            <View style={{ flexShrink: 0, marginTop: props.multiline ? 2 : 0 }}>
              <Icon
                name={iconName() as IconName}
                size={(props.size ?? "md") === "sm" ? 14 : (props.size ?? "md") === "lg" ? 20 : 16}
                color={props.disabled ? colors()?.contentDisabled ?? placeholderColor() : placeholderColor()}
              />
            </View>
          )}
        </If>
        <LibraryFieldInput
          ref={props.inputRef}
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          multiline={props.multiline}
          masked={props.masked}
          readonly={Boolean(props.readonly || props.disabled)}
          disabled={Boolean(props.disabled)}
          autoFocus={autoFocus}
          keyboardType={props.content === "email" ? "email-address" : props.content ? "number-pad" : undefined}
          autoCapitalize={props.content ? "none" : undefined}
          autoCorrect={props.content ? false : undefined}
          autoComplete={props.content === "number" ? undefined : props.content}
          accessibilityLabel={props.accessibilityLabel ?? props.label ?? props.placeholder}
          accessibilityDescription={props.accessibilityDescription}
          onFocus={props.onFocus}
          onBlur={() => {
            setComposing(false);
            props.onBlur?.();
          }}
          onCompositionChange={event => setComposing(event.composing)}
          onChange={e => {
            if (props.disabled) return;
            modalForm?.markEdited();
            props.onChange(e.value);
          }}
          onSubmit={e => {
            if (composing) return;
            if (props.onSubmit) props.onSubmit(e.text);
            else if (!props.multiline && modalForm?.hasSubmit()) modalForm.submit();
          }}
          onKeyPress={props.onKeyPress}
          style={{
            flex: 1,
            minWidth: 0,
            height: props.multiline ? undefined : "100%",
            minHeight: props.multiline
              ? Math.max(48, (props.minHeight ?? 84) - 16)
              : Math.max(24, fieldHeight() - 2),
            color: props.disabled && colors() ? colors()?.contentDisabled : chrome() ? palette().chromeText : palette().text,
            placeholderColor: placeholderColor(),
            caretColor: palette().accent,
            fontFamily: props.monospace ? fontMono() : inputFontSans(),
            fontSize: inputFontSize(),
            fontWeight: props.monospace ? designTokens.typography.mono.weight : designTokens.typography.label.weight,
            letterSpacing: props.monospace ? 0 : inputFontSize() * designTokens.typography.label.tracking,
            lineHeight: props.multiline
              ? textLineHeight(props.monospace ? 12 : 13, 1.5)
              : inputFontSize() * Number((props.monospace ? designTokens.typography.mono : designTokens.typography.label).lineHeight),
          }}
        />
        <If
          when={Boolean(
            props.clearable && props.value.length > 0 && !props.readonly && !props.disabled,
          )}
        >
          <IconButton
            icon="close"
            size="xs"
            iconSize={11}
            surface={props.surface}
            tooltip={props.clearLabel ?? tr("common.clear")}
            accessibilityLabel={props.clearLabel ?? tr("common.clear")}
            onPress={() => props.onChange("")}
            style={{ width: 20, height: 20 }}
          />
        </If>
        <If when={Boolean(props.trailing)}>
          <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 0, gap: 4 }}>
            {props.trailing}
          </View>
        </If>
      </FieldSurface>
      <If when={props.error ?? ""}>
        {errText => (
          <Text
            style={textStyle("caption", { color: palette().danger })}
          >
            {errText()}
          </Text>
        )}
      </If>
      <If when={!props.error && (props.hint ?? "") ? props.hint! : ""}>
        {hintText => (
          <Text
            style={textStyle("caption")}
          >
            {hintText()}
          </Text>
        )}
      </If>
    </View>
    </UiTheme.Provider>
  );
}

export type InputBoxProps = TextFieldProps;

/**
 * Canonical shared input primitive (alias for `TextField`) giving every scene
 * consistent height, hairline framing, focus glow, and optional leading/trailing
 * affordances without hand-rolling raw `<Input>` boxes.
 */
export function InputBox(props: InputBoxProps) {
  return <TextField {...props} />;
}

export interface SearchFieldProps {
  testID?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (text: string) => void;
  onKeyPress?: (e: { key: string }) => void;
  onClear?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onCompositionChange?: (composing: boolean) => void;
  placeholder?: string;
  shortcut?: string;
  countLabel?: string;
  clearLabel?: string;
  clearTestID?: string;
  trailing?: JSX.Element;
  trailingAction?: JSX.Element;
  footer?: JSX.Element;
  leadingIcon?: IconName | false;
  size?: InputSize;
  variant?: "default" | "embedded" | "panel";
  pill?: boolean;
  surface?: ControlSurface;
  autoFocus?: boolean;
  disabled?: boolean;
  readonly?: boolean;
  invalid?: boolean;
  accessibilityLabel?: string;
  accessibilityExpanded?: boolean;
  accessibilityActiveDescendant?: ViewRef | null;
  inputRef?: InputRef | ((node: InputRef) => void);
  style?: StyleProp<ViewStyle>;
}

/** A search field that can paint its own surface or share its container's surface. */
export { SearchField as SearchInput };

export function SearchField(props: SearchFieldProps) {
  let composing = false;
  const setComposing = (active: boolean) => {
    if (composing === active) return;
    composing = active;
    props.onCompositionChange?.(active);
  };
  cleanup(() => setComposing(false));
  const chrome = () => props.surface === "chrome";
  const colors = designControlColors;
  const panel = () => props.variant === "panel";
  const embedded = () => props.variant === "embedded";
  const bare = () => embedded() || panel();
  const metrics = designTokens.metrics.searchField;
  const size = () => props.size ?? "sm";
  const placeholderColor = () => chrome() ? palette().chromeTextMuted : colors()?.fieldPlaceholder ?? palette().textMuted;
  const clearSize = designTokens.metrics.iconButton.size.xs;
  const fieldHeight = () => {
    const base = metrics[size()];
    return compactLayout() ? Math.max(base, 36) : base;
  };
  const inputFontSize = () => {
    const base = textSize(designTokens.typography.label.size);
    return compactLayout() ? Math.max(16, base) : base;
  };
  const row = (isPanel: boolean) => (
    <FieldSurface appearance={bare() ? "embedded" : "field"} shape={(props.pill ?? true) ? "pill" : "field"}
      disabled={props.disabled} invalid={props.invalid}
      testID={isPanel ? undefined : props.testID}
      style={[
        {
          height: fieldHeight(),
          minHeight: fieldHeight(),
          gap: metrics.gap,
          paddingLeft: embedded() ? 0 : metrics.padding,
          paddingRight: embedded() ? 0 : props.value.length > 0 || props.trailingAction
            ? Math.max(0, (fieldHeight() - clearSize) / 2)
            : metrics.padding,
          paddingVertical: 0,
        },
        isPanel ? undefined : props.style,
      ]}
    >
      <If when={props.leadingIcon !== false}>
        <Icon
          name={props.leadingIcon || "search"}
          size={size() === "lg" ? designTokens.metrics.buttonIcons.leading.lg
            : designTokens.metrics.iconButton.glyph[size()]}
          color={props.disabled ? colors()?.contentDisabled ?? placeholderColor() : placeholderColor()}
        />
      </If>
      <LibraryFieldInput
        ref={props.inputRef}
        value={props.value}
        placeholder={props.placeholder ?? `${tr("common.search")}…`}
        autoFocus={props.autoFocus && !props.disabled}
        disabled={props.disabled}
        readonly={props.readonly || props.disabled}
        role={props.accessibilityExpanded === undefined ? undefined : "combobox"}
        accessibilityLabel={props.accessibilityLabel ?? props.placeholder ?? tr("common.search")}
        accessibilityState={props.accessibilityExpanded === undefined ? undefined : { expanded: props.accessibilityExpanded }}
        accessibilityActiveDescendant={props.accessibilityActiveDescendant}
        onChange={e => {
          if (!props.disabled && !props.readonly) props.onChange(e.value);
        }}
        submitBehavior={props.onSubmit ? "submit" : undefined}
        onSubmit={e => {
          if (!composing && !props.disabled) props.onSubmit?.(e.text);
        }}
        onKeyPress={props.onKeyPress}
        onFocus={props.onFocus}
        onBlur={() => {
          setComposing(false);
          props.onBlur?.();
        }}
        onCompositionChange={event => setComposing(event.composing)}
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          minHeight: Math.max(24, fieldHeight() - 2),
          color: props.disabled && colors() ? colors()?.contentDisabled : chrome() ? palette().chromeText : palette().text,
          placeholderColor: placeholderColor(),
          caretColor: palette().accent,
          fontFamily: inputFontSans(),
          fontSize: inputFontSize(),
          fontWeight: designTokens.typography.label.weight,
          lineHeight: inputFontSize() * Number(designTokens.typography.label.lineHeight),
          letterSpacing: inputFontSize() * designTokens.typography.label.tracking,
        }}
      />
      {props.trailing}
      <If when={props.countLabel ?? ""}>
        {count => (
          <Text
            style={{
              flexShrink: 0,
              color:
                props.surface === "chrome"
                  ? palette().chromeTextMuted
                  : palette().textMuted,
              fontSize: textSize(11),
              fontWeight: "500",
              fontVariant: ["tabular-nums"],
              lineHeight: textLineHeight(11, 1.3),
            }}
          >
            {count()}
          </Text>
        )}
      </If>
      <If when={props.value.length === 0 && (props.shortcut ?? "") ? props.shortcut! : ""}>
        {keys => <KbdHint keys={keys()} surface={props.surface} />}
      </If>
      {props.trailingAction}
      <If when={props.value.length > 0}>
        <IconButton
          icon="close"
          size="xs"
          surface={props.surface}
          disabled={props.disabled || props.readonly}
          testID={props.clearTestID}
          tooltip={props.clearLabel ?? tr("common.clearSearch")}
          accessibilityLabel={props.clearLabel ?? tr("common.clearSearch")}
          onPress={props.onClear ?? (() => props.onChange(""))}
        />
      </If>
    </FieldSurface>
  );
  return (
    <UiTheme.Provider value={controlAppearance(props.surface)}>
    <If when={panel()} else={row(false)}>
      <FieldSurface appearance="panel" testID={props.testID} style={props.style} disabled={props.disabled} invalid={props.invalid}>
        {row(true)}
        {props.footer}
      </FieldSurface>
    </If>
    </UiTheme.Provider>
  );
}

export interface SceneHeaderProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  badge?: string;
  leading?: JSX.Element;
  trailing?: JSX.Element;
  compact?: boolean;
  borderBottom?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Standardized scene header always grounded on `palette().canvas` (never
 * `palette().panel`), guaranteeing readable contrast across all 9 presets
 * including split-polarity Monochrome.
 */
export function SceneHeader(props: SceneHeaderProps) {
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          paddingHorizontal: props.compact ? space.md : space.xl,
          paddingVertical: props.compact ? space.sm : space.lg,
          backgroundColor: palette().canvas,
          borderBottomWidth: props.borderBottom ? 1 : 0,
          borderColor: palette().borderSubtle,
        },
        props.style,
      ]}
    >
      <If when={Boolean(props.leading)}>
        <View style={{ flexShrink: 0 }}>{props.leading}</View>
      </If>
      <If when={props.icon ?? ""}>
        {iconName => (
          <View style={{ flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
            <Icon
              name={iconName() as IconName}
              size={props.compact ? 16 : 20}
              color={palette().textSecondary}
            />
          </View>
        )}
      </If>
      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "center", minWidth: 0, gap: space.sm }}>
          <Text
            style={{
              flexShrink: 1,
              minWidth: 0,
              color: palette().text,
              fontSize: textSize(props.compact ? 16 : 22),
              fontWeight: "600",
              letterSpacing: textTracking(props.compact ? 16 : 22),
              lineHeight: textLineHeight(props.compact ? 16 : 22, 1.22),
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.title}
          </Text>
          <If when={props.badge ?? ""}>
            {label => <Badge label={label()} tone="neutral" />}
          </If>
        </View>
        <If when={props.subtitle ?? ""}>
          {sub => (
            <Text
              style={{
                color: palette().textMuted,
                fontSize: textSize(13),
                maxWidth: 620,
                lineHeight: textLineHeight(13, 1.44),
                numberOfLines: 2,
                textOverflow: "ellipsis",
              }}
            >
              {sub()}
            </Text>
          )}
        </If>
      </View>
      <If when={Boolean(props.trailing)}>
        <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 0, gap: 8 }}>
          {props.trailing}
        </View>
      </If>
    </View>
  );
}

export type InlineBannerTone = "info" | "success" | "warning" | "danger" | "neutral";

export interface InlineBannerProps {
  tone?: InlineBannerTone;
  title?: string;
  message: string;
  icon?: IconName;
  /** Optional custom trailing CTA slot aligned cleanly to the right (e.g. Sign In button). */
  action?: JSX.Element;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** Context that belongs to a document or form. */
export function InlineBanner(props: InlineBannerProps) {
  return <UiTheme.Provider value={controlAppearance()}>
    <Alert assertive title={props.title} message={props.message} tone={props.tone}
      accessibilityLabel={props.accessibilityLabel} glyph={props.icon} style={props.style}
      closeLabel={props.onDismiss ? tr("common.dismissNotice") : undefined} onClose={props.onDismiss}
      actions={<If when={Boolean(props.action || props.actionLabel && props.onAction)}>
        <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 0, gap: space.sm }}>
          {props.action}
          <If when={props.actionLabel && props.onAction ? props.actionLabel : ""}>{label => (
            <Button label={label()} variant="secondary" size="xs" onPress={() => props.onAction?.()} />
          )}</If>
        </View>
      </If>} />
  </UiTheme.Provider>;
}

export interface SkeletonBlockProps {
  width?: ViewStyle["width"];
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Static calm loading placeholder (visual spec §2.6: no infinite shimmer/pulse). */
export function SkeletonBlock(props: SkeletonBlockProps) {
  return <LibrarySkeletonBlock {...props} height={props.height ?? 14} color={palette().skeletonBg}
    borderRadius={props.borderRadius ?? radii.xs} />;
}

export interface KpiCellProps {
  label: string;
  value: string | number;
  detail?: string;
  icon?: IconName;
  tone?: SemanticTone;
  /** Renders muted calmer typography for unavailable / sentinel values. */
  valueMuted?: boolean;
  borderLeft?: boolean;
  align?: "start" | "center";
  valueFirst?: boolean;
  style?: StyleProp<ViewStyle>;
}

function kpiValueColor(tone?: SemanticTone, muted?: boolean): string {
  if (muted) return palette().textMuted;
  if (tone === "accent") return palette().accent;
  if (tone === "success") return palette().success;
  if (tone === "warning") return palette().warning;
  if (tone === "danger") return palette().danger;
  return palette().text;
}

function KpiLabelRow(props: { label: string; icon?: IconName; centered: boolean }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: props.centered ? "center" : "flex-start",
        gap: 5,
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      <If when={props.icon ?? ""}>
        {iconName => (
          <View style={{ flexShrink: 0 }}>
            <Icon name={iconName() as IconName} size={12} color={palette().textMuted} />
          </View>
        )}
      </If>
      <Text
        style={{
          flex: props.centered ? undefined : 1,
          flexShrink: 1,
          minWidth: 0,
          maxWidth: "100%",
          color: palette().textMuted,
          fontSize: textSize(11),
          fontWeight: "500",
          lineHeight: textLineHeight(11, 1.35),
          textAlign: props.centered ? "center" : "left",
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

function KpiValueText(props: {
  value: string | number;
  tone?: SemanticTone;
  muted?: boolean;
  centered: boolean;
}) {
  return (
    <Text
      adjustsFontSizeToFit
      minimumFontScale={0.72}
      style={{
        maxWidth: "100%",
        color: kpiValueColor(props.tone, props.muted),
        fontSize: textSize(props.muted ? 14 : 22),
        fontWeight: props.muted ? "500" : "600",
        letterSpacing: props.muted ? 0 : textTracking(22),
        fontVariant: ["tabular-nums"],
        lineHeight: textLineHeight(props.muted ? 14 : 22, 1.2),
        textAlign: props.centered ? "center" : "left",
        numberOfLines: 1,
      }}
    >
      {String(props.value)}
    </Text>
  );
}

/**
 * Calm tabular-numerals KPI telemetry cell matching `src/web-ui`'s
 * PersonalOverview 5-column metric strip. Uses native `adjustsFontSizeToFit` so
 * numbers shrink gracefully instead of ellipsizing on narrow panes or large font scales.
 */
export function KpiCell(props: KpiCellProps) {
  return (
    <View
      style={[
        {
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          alignItems: props.align === "center" ? "center" : "stretch",
          paddingHorizontal: space.md,
          paddingVertical: space.md,
          gap: space.xs,
          borderLeftWidth: props.borderLeft ? 1 : 0,
          borderColor: palette().borderSubtle,
        },
        props.style,
      ]}
    >
      <If
        when={Boolean(props.valueFirst)}
        else={
          <KpiLabelRow
            label={props.label}
            icon={props.icon}
            centered={props.align === "center"}
          />
        }
      >
        <KpiValueText
          value={props.value}
          tone={props.tone}
          muted={props.valueMuted}
          centered={props.align === "center"}
        />
      </If>
      <If
        when={Boolean(props.valueFirst)}
        else={
          <KpiValueText
            value={props.value}
            tone={props.tone}
            muted={props.valueMuted}
            centered={props.align === "center"}
          />
        }
      >
        <KpiLabelRow
          label={props.label}
          icon={props.icon}
          centered={props.align === "center"}
        />
      </If>
      <If when={props.detail ?? ""}>
        {detail => (
          <Text
            style={{
              maxWidth: "100%",
              color: palette().textMuted,
              fontSize: textSize(11),
              fontVariant: ["tabular-nums"],
              lineHeight: textLineHeight(11, 1.35),
              textAlign: props.align === "center" ? "center" : "left",
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {detail()}
          </Text>
        )}
      </If>
    </View>
  );
}

export type DeviceKind =
  | "laptop"
  | "desktop"
  | "server"
  | "container"
  | "mobile"
  | "cloud"
  | "remote";

export interface DeviceGlyphProps {
  kind?: DeviceKind | (string & {});
  /** 16 (rows, badges) or 20 (phone bars, the device page header); other values snap to the nearer one. */
  size?: number;
  /** Overrides `textSecondary`. */
  color?: string;
  /** @deprecated Ignored: a device glyph draws no status (visual spec §3). Use a `StateMark` beside it. */
  status?: string;
  /** @deprecated Ignored: a device is never a selected tile. */
  active?: boolean;
  /** @deprecated Ignored: there is no status ring. */
  ringColor?: string;
}

/**
 * The lucide glyph of a device's form factor (visual spec §2.5): `laptop`
 * (laptops, macOS clients, the default), `monitor` (desktops), `server` (CLI,
 * headless), `container`, `smartphone` (phones), `globe` (browsers). It reads
 * whatever kind the caller has (a form factor, a `hostKind`, an OS name) and
 * only picks a glyph; it never decides a state.
 */
export function deviceGlyphIcon(kind?: string): IconName {
  const k = (kind ?? "").trim().toLowerCase();
  if (k === "cli" || k.includes("server") || k.includes("ssh") || k.includes("linux") || k.includes("build") || k.includes("headless")) {
    return "server";
  }
  if (k.includes("docker") || k.includes("container")) return "container";
  if (k.includes("mobile") || k.includes("phone") || k.includes("ios") || k.includes("android") || k.includes("harmony")) {
    return "smartphone";
  }
  if (k.includes("browser") || k === "web") return "globe";
  if (k.includes("cloud") || k.includes("relay")) return "cloud";
  if (k.includes("desktop") || k.includes("workstation") || k.includes("monitor") || k.includes("tower")) {
    return "monitor";
  }
  return "laptop";
}

/**
 * A device's form factor as a plain lucide glyph, 16 or 20, `textSecondary`:
 * no tile, no border, no status overlay. Devices are labels, not places.
 */
export function DeviceGlyph(props: DeviceGlyphProps) {
  const size = () => ((props.size ?? 16) >= 18 ? 20 : 16);
  return (
    <View
      style={{
        width: size(),
        height: size(),
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={deviceGlyphIcon(props.kind)} size={size()} color={props.color ?? palette().textSecondary} />
    </View>
  );
}
