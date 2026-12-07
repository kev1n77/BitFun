import type { GlyphArtwork } from "./appearance";
import { reduceMotion, Scroll, signal, View, type JSX, type StyleProp, type TextStyle, type ViewProps, type ViewRef, type ViewStyle } from "nsh";
import type { TextViewSelectionEvent } from "nsh/base";
import { Button, IconButton } from "./controls";
import { OverflowText } from "./content";
import { focusPaint, Glyph, sizeToken, space, TextLabel, token, useAppearance, type Tone } from "./appearance";
import { Spinner } from "./spinner";

export const flowSize = (name: string) => sizeToken(`control.flowChat.${name}`);

export function ConversationTitle(props: { children?: JSX.Element; testID?: string; lineHeight?: number; style?: StyleProp<TextStyle> }) {
  const size = () => {
    const base = sizeToken("type.heading.section.fontSize");
    return useAppearance().scaleText?.(base) ?? base;
  };
  return <TextLabel heading={2} testID={props.testID} size={size()}
    lineHeight={props.lineHeight ?? Math.round(size() * sizeToken("type.heading.section.lineHeight"))}
    weight={sizeToken("type.heading.section.fontWeight")}
    style={[{ minWidth: 0, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis", userSelect: "none" }, props.style]}>
    {props.children}
  </TextLabel>;
}

export function ConversationToolbar(props: { children?: JSX.Element; actions?: JSX.Element; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minWidth: 0,
    gap: sizeToken("space.1") }, props.style]}>
    {props.children}
    {props.actions}
  </View>;
}

export function MessageActionRow(props: { children?: JSX.Element; label?: string; visible?: boolean;
  live?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View accessibilityLabel={props.label} accessibilityLiveRegion={props.live ? "polite" : undefined}
    style={[{ flexDirection: "row", alignItems: "center", minHeight: flowSize("metadataActionSize"),
      gap: sizeToken("space.1") / 2, opacity: props.visible === false ? 0 : 1 }, props.style]}
    focusWithinStyle={{ opacity: 1 }}>
    {props.children}
  </View>;
}

function userMessageWidth() {
  const value = token("control.flowChat.userMessageMaxWidth");
  const width = /^min\(([\d.]+%),\s*([\d.]+)rem\)$/.exec(value);
  if (width) return { relative: width[1] as `${number}%`, absolute: Number(width[2]) * 16 };
  if (/^[\d.]+%$/.test(value)) return { relative: value as `${number}%`, absolute: undefined };
  return { relative: "100%" as const, absolute: flowSize("userMessageMaxWidth") };
}

export const flowMessageWidthLimit = () => userMessageWidth().relative;

function userMessageRadius() {
  const value = token("control.flowChat.userMessageRadius");
  const sum = /^calc\(([\d.]+)px\s*\+\s*([\d.]+)px\)$/.exec(value);
  return sum ? Number(sum[1]) + Number(sum[2]) : flowSize("userMessageRadius");
}

export function UserMessageSurface(props: {
  children?: JSX.Element;
  expanded?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  messageRef?: (view: ViewRef | null) => void;
  onSelectionChange?: (event: TextViewSelectionEvent) => void;
}) {
  const radius = () => userMessageRadius();
  const maxWidth = () => Math.min(userMessageWidth().absolute ?? Infinity, props.expanded ? Infinity : 28 * 16);
  return <View ref={view => props.messageRef?.(view)} testID={props.testID} selectable={Boolean(props.onSelectionChange)}
    onSelectionChange={props.onSelectionChange}
    style={[{
      alignSelf: "flex-end", minWidth: 0, maxWidth: Number.isFinite(maxWidth()) ? maxWidth() : undefined,
      gap: sizeToken("space.1"), borderRadius: radius(), borderCurve: "continuous",
      paddingHorizontal: radius(), paddingVertical: flowSize("userMessagePaddingBlock"),
      backgroundColor: token("color.action.quiet.hover"),
    }, props.style]}>
    {props.children}
  </View>;
}

/** The status callout inside a conversation turn. Actions and diagnostics belong to its caller. */
export function TurnNotice(props: {
  title: string;
  tone: "danger" | "warning" | "muted";
  summary?: string;
  children?: JSX.Element;
  trailing?: JSX.Element;
  detailsLabel?: string;
  facts?: readonly string[];
  diagnostic?: string;
  diagnosticAction?: JSX.Element;
  testID?: string;
}) {
  const expanded = signal(false);
  const textSize = () => {
    const size = sizeToken("type.label.sm.fontSize");
    return useAppearance().scaleText?.(size) ?? size;
  };
  const lineHeight = () => Math.round(textSize() * sizeToken("type.flow.support.lineHeight"));
  const quiet = () => props.tone === "muted";
  return <View testID={props.testID} role={props.tone === "danger" ? "alert" : "region"} accessibilityLabel={props.title}
    style={{ flexDirection: "row", alignItems: "flex-start", gap: sizeToken("space.2"), minWidth: 0,
      paddingVertical: quiet() ? 0 : sizeToken("space.2"), paddingHorizontal: quiet() ? 0 : sizeToken("space.2") + sizeToken("space.1") / 2,
      borderWidth: quiet() ? 0 : sizeToken("border.width.default"), borderRadius: sizeToken("radius.sm"), borderCurve: "continuous",
      borderColor: quiet() ? undefined : token(`color.status.${props.tone}.border`),
      backgroundColor: quiet() ? undefined : token(`color.status.${props.tone}.surface`) }}>
    <View style={{ height: lineHeight(), justifyContent: "center", flexShrink: 0 }}>
      <Glyph paths={quiet() ? "info" : "alert-circle"} size={sizeToken("control.icon.sizeMd")}
        color={token(quiet() ? "color.content.muted" : `color.status.${props.tone}.emphasis`)} />
    </View>
    <View style={{ flex: 1, minWidth: 0, gap: sizeToken("space.2") }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space(2), minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", flex: 1, minWidth: 0, gap: space(2) }}>
          <TextLabel tone={quiet() ? "muted" : "default"} size={textSize()} lineHeight={lineHeight()}
            weight={quiet() ? "400" : sizeToken("type.label.selected.fontWeight")}
            style={{ flexShrink: 1, minWidth: 0 }}>{props.title}</TextLabel>
          <If when={props.summary}>{summary => <OverflowText size={textSize()} behavior="fade" overflowStyle="ellipsis"
            textStyle={{ color: token("color.content.secondary"), lineHeight: lineHeight() }}>{summary()}</OverflowText>}</If>
        </View>
        {props.trailing}
        <If when={props.detailsLabel}>{label => <IconButton label={label()} tooltip={label()}
          testID={props.testID ? `${props.testID}-details` : undefined}
          expanded={expanded()} name={expanded() ? "chevron-down" : "chevron-right"}
          variant="quiet" boxSize={space(6)} iconSize={sizeToken("control.icon.sizeSm")}
          onPress={() => expanded.update(value => !value)} />}</If>
      </View>
      <If when={Boolean(props.detailsLabel) && expanded()}>
        <View role="group" accessibilityLabel={props.detailsLabel} style={{ gap: space(2), minWidth: 0 }}>
          <Each of={props.facts ?? []}>{line => <TextLabel mono size={sizeToken("type.meta.fontSize")} tone="muted">{line()}</TextLabel>}</Each>
          <If when={props.diagnostic}>{diagnostic => <>
            <View style={{ alignItems: "flex-end" }}>{props.diagnosticAction}</View>
            <Scroll smoothWheel style={{ maxHeight: 300, minHeight: 0 }} scrollbar>
              <TextLabel mono size={sizeToken("type.meta.fontSize")} style={{ minWidth: 0, padding: space(2),
                borderRadius: sizeToken("radius.xs"), backgroundColor: token("color.surface.canvas"), userSelect: "text" }}>
                {diagnostic()}
              </TextLabel>
            </Scroll>
          </>}</If>
        </View>
      </If>
      {props.children}
    </View>
  </View>;
}

export function FlowBody(props: { children?: JSX.Element; tone?: Tone; strong?: boolean; lines?: number }) {
  return <TextLabel tone={props.tone} size={sizeToken("type.flow.control.fontSize")}
    lineHeight={sizeToken("type.flow.body.fontSize") * sizeToken("type.flow.body.lineHeight")}
    weight={props.strong ? sizeToken("type.label.lg.fontWeight") : sizeToken("type.flow.control.fontWeight")}
    style={{ minWidth: 0, flexShrink: props.lines ? 1 : 0, numberOfLines: props.lines, textOverflow: props.lines ? "ellipsis" : undefined }}>
    {props.children}
  </TextLabel>;
}

export function ToolCardSurface(props: { children?: JSX.Element; mutedOpacity?: number; confirmation?: boolean;
  appearance?: "prominent" | "ambient"; style?: StyleProp<ViewStyle>; testID?: string }) {
  const prominent = () => props.appearance === "prominent";
  return <View testID={props.testID} style={[{ width: "100%", minWidth: 0, borderCurve: "continuous",
    gap: flowSize(prominent() ? "cardGap" : "inlineGap"),
    borderRadius: prominent() ? flowSize("cardRadius") : sizeToken("radius.md"),
    borderWidth: prominent() ? 1 : undefined,
    borderColor: props.confirmation ? token("color.status.warning.border") : prominent() ? token("color.border.subtle") : "transparent",
    backgroundColor: prominent() ? token("color.surface.raised") : "transparent",
    paddingHorizontal: prominent() ? flowSize("cardPaddingInline") : undefined,
    paddingVertical: prominent() ? flowSize("cardPaddingBlock") : undefined,
    opacity: props.mutedOpacity ?? 1,
  }, props.style]}>{props.children}</View>;
}

export function ToolCardDetails(props: { children?: JSX.Element; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ minWidth: 0, gap: space(2), paddingHorizontal: sizeToken("control.toolCard.expandedPaddingInline"),
    paddingVertical: space(2), borderRadius: sizeToken("radius.md"), backgroundColor: token("color.surface.tertiary") }, props.style]}>
    {props.children}
  </View>;
}

export function flowTranscriptRowStyle(height: number, interactive: boolean): ViewStyle {
  const inset = space(1) + space(1) / 2;
  return {
    flexDirection: "row", alignItems: "center", gap: space(2), minHeight: height, paddingHorizontal: inset,
    paddingVertical: 0, marginLeft: -inset, borderRadius: sizeToken("radius.md"), borderCurve: "continuous",
    cursor: interactive ? "pointer" : "default", userSelect: interactive ? "none" : undefined,
  };
}

export function FlowDisclosureRow(props: Pick<ViewProps, "style" | "hoverStyle" | "activeStyle" | "focusVisibleStyle" |
  "onPress" | "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur" | "hitSlop" | "tooltip" | "accessibilityHint"> & {
  label: string; expanded?: boolean; children?: JSX.Element;
}) {
  return <View role={props.onPress ? "button" : undefined} accessibilityLabel={props.label} accessibilityHint={props.accessibilityHint}
    accessibilityState={props.onPress ? { expanded: props.expanded } : undefined} tooltip={props.tooltip} hitSlop={props.hitSlop}
    onPress={props.onPress} onMouseEnter={props.onMouseEnter} onMouseLeave={props.onMouseLeave} onFocus={props.onFocus} onBlur={props.onBlur}
    style={[{ flexDirection: "row", alignItems: "center", minWidth: 0, borderRadius: sizeToken("radius.sm"),
      gap: flowSize("rowIconGap"), cursor: props.onPress ? "pointer" : "default", userSelect: "none",
      transitionProperty: "background-color, transform", transitionDuration: reduceMotion() ? 0 : 120 }, props.style]}
    hoverStyle={props.hoverStyle ?? (props.onPress ? { backgroundColor: token("color.surface.subtle") } : undefined)}
    activeStyle={props.activeStyle} focusVisibleStyle={props.focusVisibleStyle ?? (props.onPress ? focusPaint(-1) : undefined)}>
    {props.children}
  </View>;
}

export function FlowRowIconSlot(props: { children?: JSX.Element; size?: number; style?: StyleProp<ViewStyle> }) {
  const size = () => props.size ?? sizeToken("control.icon.sizeMd");
  return <View style={[{ width: size(), height: size(), alignItems: "center", justifyContent: "center", flexShrink: 0 }, props.style]}>
    {props.children}
  </View>;
}

export function FlowCard(props: {
  label: string;
  summary?: string;
  glyph: GlyphArtwork;
  leading?: JSX.Element;
  children?: JSX.Element;
  trailing?: JSX.Element;
  expanded?: boolean;
  onToggle?: () => void;
  prominent?: boolean;
  tone?: Tone;
  live?: boolean;
  previewState?: "hover" | "focus" | "confirmation";
  statusLabel?: string;
}) {
  const content = () => <>
    <If when={props.live} else={props.leading ?? <Glyph paths={props.glyph} size={flowSize("rowIconSize")} tone={props.tone ?? "muted"} />}>
      <Spinner size={flowSize("rowIconSize")} />
    </If>
    <FlowBody strong={props.prominent} tone={props.tone ?? "secondary"}>{props.label}</FlowBody>
    <If when={props.summary}><View style={{ flex: 1, minWidth: 0 }}><FlowBody tone="muted" lines={1}>{props.summary}</FlowBody></View></If>
    <If when={props.statusLabel}><FlowBody tone={props.tone ?? "muted"}>{props.statusLabel}</FlowBody></If>
  </>;
  const row = () => ({ flexDirection: "row" as const, alignItems: "center" as const, gap: flowSize("controlGap"), minWidth: 0,
    minHeight: flowSize("rowIconSize") + 2 * flowSize("controlPaddingBlock"), flex: 1 });
  return <ToolCardSurface appearance={props.prominent ? "prominent" : "ambient"} confirmation={props.previewState === "confirmation"}>
    <View style={{ flexDirection: "row", alignItems: "center", minWidth: 0, gap: flowSize("controlGap") }}>
      <If when={props.onToggle} else={<View style={row()}>{content()}</View>}>
        <Button label={props.label} expanded={props.expanded} onPress={() => props.onToggle?.()} size="xs" variant="quiet"
          style={[row(), { justifyContent: "flex-start", alignSelf: "stretch", paddingHorizontal: 0, minHeight: row().minHeight,
            backgroundColor: props.previewState === "hover" ? token("color.action.neutral.surfaceHover") : undefined,
            outlineWidth: props.previewState === "focus" ? 2 : 0, outlineColor: token("color.focus.ring") }]}>
          {content()}
          <Glyph paths={props.expanded ? "chevron-down" : "chevron-right"} size={flowSize("rowIconSize")} tone="muted" />
        </Button>
      </If>
      {props.trailing}
    </View>
    <If when={props.expanded}><View style={{ marginLeft: props.prominent ? 0 : flowSize("rowIconSize") + flowSize("controlGap"),
      gap: flowSize("controlGap"), minWidth: 0 }}>{props.children}</View></If>
  </ToolCardSurface>;
}
