import { Text, View, effect, signal, type Align, type JSX, type Placement } from "nsh";
import { Tooltip } from "nsh/base";
import { sizeToken, token, useAppearance, type UiAppearance } from "./appearance";
import { createPopupFade, MOTION_DURATION, MOTION_EASE_STANDARD } from "./motion";

// --- Styled Tooltip Bubble (`nsh/base` <Tooltip>) ---

// Shared warm-window state: once a toolbar tooltip has opened, hovering an
// adjacent tooltip within 380ms opens it immediately with zero entrance delay.
const tooltipWarm = signal(false);
const tooltipDismissEpoch = signal(0);
let tooltipCoolTimer: ReturnType<typeof setTimeout> | null = null;

/** Closes tooltips when their owning action changes the displayed content. */
export function dismissAllTooltips(): void {
  if (tooltipCoolTimer) {
    clearTimeout(tooltipCoolTimer);
    tooltipCoolTimer = null;
  }
  tooltipWarm.set(false);
  tooltipDismissEpoch.update(epoch => epoch + 1);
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

export interface TooltipBubbleAppearance {
  border: string;
  popoverBg: string;
  shadowTooltip: string;
  text: string;
  textElevatedMuted: string;
}

export interface TooltipBubbleProps {
  appearance?: TooltipBubbleAppearance;
  theme?: UiAppearance;
  compact?: boolean;
  monospace?: string;
  textSize?: (size: number) => number;
  textLineHeight?: (size: number, ratio: number) => number;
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
 * Off in compact mode: on a phone a tap leaves the pointer
 * where it was, so a hover tooltip would stay up after the tap.
 */
export function TooltipBubble(props: TooltipBubbleProps) {
  const open = signal(false);
  const theme = () => props.theme ?? useAppearance();
  const space = (step: number) => sizeToken(`space.${step}`, theme());
  const color = (name: string) => token(name, theme());
  const textSize = (size: number) => props.textSize?.(size) ?? theme().scaleText?.(size) ?? size;
  const textLineHeight = (size: number, ratio: number) => props.textLineHeight?.(size, ratio) ?? textSize(size) * ratio;
  const fade = createPopupFade(open, 120);
  let lastEpoch = tooltipDismissEpoch();
  effect(() => {
    const epoch = tooltipDismissEpoch();
    if (epoch === lastEpoch) return;
    lastEpoch = epoch;
    open.set(false);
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
      disabled={props.compact}
      endingStyle={{ opacity: 0 }}
      style={{ transitionProperty: "opacity", transitionDuration: MOTION_DURATION.fast, transitionTimingFunction: MOTION_EASE_STANDARD }}
    >
      <View
        style={{
          opacity: fade.present() ? fade.opacity : 0,
          flexDirection: "row",
          alignItems: "center",
          gap: space(1),
          paddingHorizontal: space(2),
          paddingVertical: space(1),
          borderRadius: sizeToken("radius.sm", theme()),
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: props.appearance?.border ?? color("color.border.default"),
          backgroundColor: props.appearance?.popoverBg ?? color("color.surface.raised"),
          boxShadow: props.appearance?.shadowTooltip ?? color("shadow.overlay"),
          maxWidth: 260,
        }}
      >
        <If
          when={Boolean(props.children)}
          else={
            <View style={{ flexDirection: "row", alignItems: "center", gap: space(1), minWidth: 0, flexShrink: 1 }}>
              <Text
                style={{
                  flexShrink: 1,
                  minWidth: 0,
                  color: props.appearance?.text ?? color("color.content.primary"),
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
                      color: props.appearance?.textElevatedMuted ?? color("color.content.muted"),
                      fontFamily: props.monospace ?? theme().monospace,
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
