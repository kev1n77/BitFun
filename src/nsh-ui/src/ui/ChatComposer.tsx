import { type JSX, type ViewRef } from "nsh";
import { ChatComposer as SharedChatComposer } from "../../../../design-system/packages/nsh-ui/src/flowChat";
import { designTokens } from "../generated/designTokens";
import { designControlColors, elevationShadow, palette, radii, space } from "../theme";
import { MOTION_DURATION, paintTransition } from "./motion";
import { phoneGlassStyle } from "./phone/PhoneMaterial";
import { nativeIOSPhone } from "./phone/phoneTokens";

export const chatComposerMetrics = designTokens.metrics.chatComposer;
export const CHAT_COMPOSER_MAX_LINES = 5;

export function ChatComposer(props: {
  editor: JSX.Element;
  startActions: JSX.Element;
  endActions: JSX.Element;
  attachmentStrip?: JSX.Element;
  contextBar?: JSX.Element;
  cardRef?: (view: ViewRef | null) => void;
  dragging?: boolean;
  compact?: boolean;
}) {
  const glass = nativeIOSPhone();
  return (
    <SharedChatComposer
      surfaceRef={props.cardRef}
      testID="chat-composer-surface"
      layout={props.compact ? "compact" : "expanded"}
      dragging={props.dragging}
      editor={props.editor}
      startActions={props.startActions}
      endActions={props.endActions}
      attachmentStrip={props.attachmentStrip}
      contextBar={props.contextBar}
      paint={{ surface: palette().panelRaised, border: designControlColors()?.composerBorder ?? palette().border,
        hoverBorder: palette().borderStrong, focusBorder: palette().border,
        dragFill: palette().accentSoft, dragBorder: palette().accent, shadow: palette().shadowComposer }}
      style={[paintTransition(MOTION_DURATION.fast),
        { borderRadius: radii.xl + space.xs },
        props.contextBar != null ? { minHeight: chatComposerMetrics.expandedHeight - space.md } : undefined,
        glass ? {
          ...phoneGlassStyle,
          borderRadius: space.xxl,
          ...(props.dragging ? {} : { borderWidth: 0 }),
          boxShadow: elevationShadow(1, { focused: true }),
          overflow: "visible",
        } : undefined]}
    />
  );
}
