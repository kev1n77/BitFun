import { PanResponder, View, type JSX } from "nsh";
import { popSettingsCompactSubpage } from "../../settingsNav";
import { activeScene, canGoBack, goBackScene } from "../../state";
import { nativeIOSPhone } from "./phoneTokens";

export function PhoneEdgeBackGesture(props: { enabled: boolean; children?: JSX.Element }): JSX.Element {
  const canSwipeBack = () => canGoBack() || (activeScene() === "settings");
  const responder = PanResponder.create({
    onStartShouldSetPanResponder: (_event, state) => nativeIOSPhone() && props.enabled && canSwipeBack() && state.x0 <= 24,
    onMoveShouldSetPanResponder: (_event, state) =>
      nativeIOSPhone() && props.enabled && canSwipeBack() && state.x0 <= 24 && state.dx > 12 && Math.abs(state.dx) > Math.abs(state.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_event, state) => {
      if (state.dx >= 72 && Math.abs(state.dy) < 80) {
        if (activeScene() === "settings" && popSettingsCompactSubpage()) return;
        if (canGoBack()) goBackScene();
      }
    },
  });
  return (
    <View {...responder.panHandlers} style={{ flex: 1, minWidth: 0, minHeight: 0, flexDirection: "column", position: "relative" }}>
      {props.children}
    </View>
  );
}
