import { Animated, cleanup, createAnimatedValue, PanResponder, View, type CompositeAnimation, type JSX } from "nsh";
import { popSettingsCompactSubpage } from "../../settingsNav";
import { activeScene, canGoBack, goBackScene, navigateScene } from "../../state";
import { MOTION_SPRING_SNAPPY, motionReduced } from "../motion";
import { nativeIOSPhone } from "./phoneTokens";

export function PhoneEdgeBackGesture(props: { enabled: boolean; children?: JSX.Element }): JSX.Element {
  const canSwipeBack = () => canGoBack() || activeScene() === "settings" || activeScene() === "sessions";
  const dragX = createAnimatedValue(0);
  let activeAnim: CompositeAnimation | null = null;

  const stopAnim = () => {
    activeAnim?.stop();
    activeAnim = null;
  };
  cleanup(stopAnim);

  const springBack = (vx = 0) => {
    stopAnim();
    if (motionReduced()) {
      dragX.set(0);
      return;
    }
    activeAnim = Animated.spring(dragX, {
      toValue: 0,
      ...MOTION_SPRING_SNAPPY,
      velocity: Math.max(-4, Math.min(4, vx / 300)),
    });
    void activeAnim.start(() => { activeAnim = null; });
  };

  const responder = PanResponder.create({
    onStartShouldSetPanResponder: (_event, state) =>
      nativeIOSPhone() && props.enabled && canSwipeBack() && state.x0 <= 24,
    onMoveShouldSetPanResponder: (_event, state) =>
      nativeIOSPhone() && props.enabled && canSwipeBack() && state.x0 <= 24 && state.dx > 12 && Math.abs(state.dx) > Math.abs(state.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      stopAnim();
    },
    onPanResponderMove: (_event, state) => {
      if (motionReduced()) return;
      const clamped = Math.max(0, Math.min(260, state.dx * 0.88));
      dragX.set(clamped);
    },
    onPanResponderRelease: (_event, state) => {
      const committed = (state.dx >= 72 || (state.dx >= 28 && state.vx > 480)) && Math.abs(state.dy) < 90;
      if (committed) {
        stopAnim();
        dragX.set(0);
        if (activeScene() === "settings" && popSettingsCompactSubpage()) return;
        if (activeScene() === "sessions") {
          navigateScene("all-sessions");
          return;
        }
        if (canGoBack()) goBackScene();
        return;
      }
      springBack(state.vx);
    },
    onPanResponderTerminate: () => {
      springBack();
    },
  });

  return (
    <View
      {...responder.panHandlers}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        flexDirection: "column",
        position: "relative",
        transform: [{ translateX: dragX }],
      }}
    >
      {props.children}
    </View>
  );
}
