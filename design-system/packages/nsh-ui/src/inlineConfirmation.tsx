import { Text, View, signal, type JSX } from "nsh";
import { focusPaint, sizeToken, space, token, useAppearance } from "./appearance";
import { Button, IconButton, type ButtonSize, type ButtonVariant } from "./controls";
import type { LibraryIconName } from "./icon";
import { MOTION_DURATION, pressTransition, tactileActiveStyle } from "./motion";

const colorTokens = {
  actionPrimaryFg: "color.action.primary.content",
  borderSubtle: "color.border.subtle",
  panelHover: "color.action.neutral.surfaceHover",
  dangerBorder: "color.status.danger.border",
  warningBorder: "color.status.warning.border",
  dangerSoft: "color.status.danger.surface",
  warningSoft: "color.status.warning.surface",
  danger: "color.status.danger.content",
  text: "color.content.primary",
} as const;

export type InlineConfirmationAppearance = Partial<Record<keyof typeof colorTokens, string>>;

function paint(name: keyof typeof colorTokens, appearance?: InlineConfirmationAppearance) {
  return appearance?.[name] ?? token(colorTokens[name]);
}

function touchSlop(size: ButtonSize, compact?: boolean) {
  const desktop = size === "xs" ? 3 : undefined;
  if (!compact) return desktop;
  const height = sizeToken(size === "xs" ? "control.button.xsHeight" : `control.height.${size}`);
  return Math.max(0, Math.ceil((44 - height) / 2)) || desktop;
}

const textSize = (size: number) => useAppearance().scaleText?.(size) ?? size;
const textLineHeight = (size: number, factor: number) => Math.round(textSize(size) * factor);

export interface InlineConfirmBarProps {
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmTestID?: string;
  cancelTestID?: string;
  leading?: JSX.Element;
  variant?: "plain" | "tinted";
  danger?: boolean;
  compact?: boolean;
  appearance?: InlineConfirmationAppearance;
  onConfirm: () => void;
  onCancel: () => void;
}

export function InlineConfirmBar(props: InlineConfirmBarProps) {
  const plain = () => props.variant === "plain";
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: plain() ? space(4) : 12,
        paddingVertical: plain() ? space(3) : 8,
        borderRadius: plain() ? 0 : sizeToken("radius.md"),
        borderCurve: "continuous",
        borderWidth: plain() ? 0 : 1,
        borderColor: props.danger ? paint("dangerBorder", props.appearance) : paint("warningBorder", props.appearance),
        backgroundColor: plain() ? undefined : props.danger ? paint("dangerSoft", props.appearance) : paint("warningSoft", props.appearance),
      }}
    >
      <View style={{ flex: 1, minWidth: plain() ? 180 : 140, flexDirection: "row", alignItems: "flex-start", gap: space(2) }}>
        {props.leading}
        <Text style={{ flex: 1, minWidth: 0, color: plain() ? token("color.content.secondary") : paint("text", props.appearance),
          fontSize: textSize(plain() ? 13 : 12), fontWeight: plain() ? "400" : "500",
          lineHeight: textLineHeight(plain() ? 13 : 12, 1.42) }}>{props.message}</Text>
      </View>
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
          testID={props.cancelTestID}
          accessibilityLabel={props.cancelTestID}
          label={props.cancelLabel}
          variant="ghost"
          size="sm"
          hitSlop={touchSlop("sm", props.compact)}
          onPress={props.onCancel}
        />
        <Button
          testID={props.confirmTestID}
          accessibilityLabel={props.confirmTestID}
          label={props.confirmLabel}
          variant={props.danger ? "fill" : "primary"}
          tone={props.danger ? "danger" : undefined}
          size="sm"
          hitSlop={touchSlop("sm", props.compact)}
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
  icon?: LibraryIconName;
  variant?: ButtonVariant | "danger";
  appearance?: InlineConfirmationAppearance;
  compact?: boolean;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  tooltip?: string | JSX.Element;
  accessibilityLabel?: string;
  confirmAccessibilityLabel?: string;
  cancelAccessibilityLabel?: string;
  confirmLabel: string;
  cancelLabel: string;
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
    if (props.compact) return 44;
    if (props.size === "xs") return 24;
    if (props.size === "md") return sizeToken("control.height.md");
    return sizeToken("control.height.sm");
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
            variant={props.variant === "danger" ? "fill" : props.variant ?? "fill"}
            tone={props.variant === undefined || props.variant === "danger" ? "danger" : undefined}
            size={props.size ?? "sm"}
            hitSlop={touchSlop(props.size ?? "sm", props.compact)}
            disabled={props.disabled}
            loading={props.loading}
            accessibilityLabel={props.accessibilityLabel}
            onPress={() => setConfirming(true)}
          />
        ) : (
          <IconButton
            name={props.icon ?? "trash"}
            label={props.accessibilityLabel ?? props.confirmLabel}
            size={props.size === "md" ? "md" : props.size === "xs" ? "xs" : "sm"}
            tone="danger"
            hitSlop={touchSlop(props.size === "md" ? "md" : props.size === "xs" ? "xs" : "sm", props.compact)}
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
          borderRadius: sizeToken("radius.md"),
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: paint("dangerBorder", props.appearance),
          backgroundColor: paint("dangerSoft", props.appearance),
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
            paddingHorizontal: space(2),
            borderRadius: sizeToken("radius.sm"),
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            userSelect: "none",
            ...pressTransition(MOTION_DURATION.fast),
          }}
          hoverStyle={{ backgroundColor: paint("panelHover", props.appearance) }}
          activeStyle={tactileActiveStyle(0.96)}
          focusVisibleStyle={{ ...focusPaint(), outlineOffset: -1 }}
        >
          <Text
            style={{
              color: paint("text", props.appearance),
              fontSize: textSize(12),
              lineHeight: textLineHeight(12, 1.2),
              fontWeight: "500",
            }}
          >
            {props.cancelLabel}
          </Text>
        </View>
        <View style={{ width: 1, height: 12, backgroundColor: paint("borderSubtle", props.appearance) }} />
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
            paddingHorizontal: space(2),
            borderRadius: sizeToken("radius.sm"),
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: paint("danger", props.appearance),
            cursor: "pointer",
            userSelect: "none",
            ...pressTransition(MOTION_DURATION.fast),
          }}
          hoverStyle={{ opacity: 0.92 }}
          activeStyle={tactileActiveStyle(0.96)}
          focusVisibleStyle={{ ...focusPaint(), outlineOffset: -1 }}
        >
          <Text
            style={{
              color: paint("actionPrimaryFg", props.appearance),
              fontSize: textSize(12),
              lineHeight: textLineHeight(12, 1.2),
              fontWeight: "600",
            }}
          >
            {props.confirmLabel}
          </Text>
        </View>
      </View>
    </If>
  );
}
