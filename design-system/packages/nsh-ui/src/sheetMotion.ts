import {
  Animated, PanResponder, cleanup, createAnimatedValue, effect, signal, untracked,
  type AnimatedNode, type CompositeAnimation, type ViewStyle,
} from "nsh";
import { MOTION_DURATION, MOTION_EASE_DRAWER_BEZIER, MOTION_EASE_STANDARD_BEZIER,
  REDUCED_MOTION_FADE_MS, motionReduced } from "./motion";

export type SheetEdge = "bottom" | "left" | "right" | "center";

export interface SheetMotionOptions {
  open: () => boolean;
  edge: () => SheetEdge;
  /** Full slide distance in px (sheet height for bottom, drawer width for left/right). */
  extent: () => number;
  /** Keep mounted during exit animation even in headless test host (for in-tree overlays). */
  animateHeadlessExit?: boolean;
  compact?: () => boolean;
  instant?: () => boolean;
  /** Return false to rubber-band and snap back instead of dismissing (e.g. unsaved form). */
  canDismiss?: () => boolean;
  onDismiss?: () => void;
}

/**
 * Interruptible presence + 1:1 velocity-aware drag-to-dismiss engine shared by
 * phone bottom sheets (`ModalDialog`), side drawers (`CompactDrawer`,
 * `OverlaySidebarDrawer`, `AuxPaneSheet`), and desktop centered dialogs.
 *
 * One `AnimatedValue` (`progress: 0..1`) drives surface travel AND backdrop dim
 * in lockstep so reversing mid-close or mid-drag never drifts or jumps.
 */
export function createSheetMotion(options: SheetMotionOptions) {
  const present = signal(untracked(options.open));
  const progress = createAnimatedValue(untracked(options.open) ? 1 : 0);
  let activeAnim: CompositeAnimation | null = null;
  let dragging = false;
  const duration = (mobile: number, desktop: number) => options.compact?.() ? mobile : desktop;

  const stopAnim = () => {
    activeAnim?.stop();
    activeAnim = null;
  };
  cleanup(stopAnim);

  const runTo = (target: 0 | 1, ms: number, onDone?: (finished: boolean) => void) => {
    stopAnim();
    activeAnim = Animated.timing(progress, {
      toValue: target,
      duration: ms,
      easing: motionReduced() ? MOTION_EASE_STANDARD_BEZIER : MOTION_EASE_DRAWER_BEZIER,
    });
    void activeAnim.start(({ finished }) => {
      activeAnim = null;
      onDone?.(finished);
    });
  };

  effect(() => {
    const isOpen = options.open();
    if (isOpen) {
      if (!untracked(present)) {
        stopAnim();
        progress.set(0);
        present.set(true);
      }
      if (dragging) return;
      const edge = untracked(options.edge);
      const enterMs = motionReduced()
        ? REDUCED_MOTION_FADE_MS
        : edge === "center"
          ? duration(340, MOTION_DURATION.sheetInDesktop)
          : duration(MOTION_DURATION.sheetInMobile, MOTION_DURATION.drawerIn);
      runTo(1, enterMs);
      return;
    }

    if (!untracked(present)) return;
    if (options.instant?.() && !options.animateHeadlessExit) {
      stopAnim();
      progress.set(0);
      present.set(false);
      return;
    }

    const edge = untracked(options.edge);
    const exitMs = motionReduced()
      ? REDUCED_MOTION_FADE_MS
      : edge === "center"
        ? MOTION_DURATION.sheetOutDesktop
        : duration(MOTION_DURATION.sheetOutMobile, MOTION_DURATION.drawerOut);
    runTo(0, exitMs, finished => {
      if (finished && !options.open()) present.set(false);
    });
  });

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, state) => {
      if (!options.open() || !options.onDismiss) return false;
      const edge = options.edge();
      if (edge === "center") return false;
      if (edge === "bottom") return state.dy > 8 && Math.abs(state.dy) > Math.abs(state.dx) * 1.2;
      if (edge === "left") return state.dx < -8 && Math.abs(state.dx) > Math.abs(state.dy) * 1.2;
      return state.dx > 8 && Math.abs(state.dx) > Math.abs(state.dy) * 1.2;
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      dragging = true;
      stopAnim();
    },
    onPanResponderMove: (_event, state) => {
      if (!dragging) return;
      const edge = options.edge();
      const span = Math.max(180, options.extent());
      const rawDelta = edge === "bottom" ? state.dy : edge === "left" ? -state.dx : state.dx;
      const nextProgress = rawDelta >= 0
        ? Math.max(0, 1 - rawDelta / span)
        : 1 + Math.min(0.08, (-rawDelta * 0.18) / span);
      progress.set(nextProgress);
    },
    onPanResponderRelease: (_event, state) => {
      dragging = false;
      const edge = options.edge();
      const span = Math.max(180, options.extent());
      const rawDelta = edge === "bottom" ? state.dy : edge === "left" ? -state.dx : state.dx;
      const velocity = edge === "bottom" ? state.vy : edge === "left" ? -state.vx : state.vx;
      const allowed = options.canDismiss ? options.canDismiss() : true;
      const shouldDismiss = allowed && (rawDelta > span * 0.32 || velocity > 520);

      if (shouldDismiss && options.onDismiss) {
        options.onDismiss();
        // If the owner refused to close (e.g. unsaved confirmation), spring back cleanly.
        if (options.open()) {
          if (motionReduced()) {
            progress.set(1);
          } else {
            stopAnim();
            activeAnim = Animated.spring(progress, {
              toValue: 1,
              stiffness: 420,
              damping: 38,
              mass: 1,
            });
            void activeAnim.start();
          }
        }
        return;
      }

      if (motionReduced()) {
        progress.set(1);
        return;
      }
      stopAnim();
      activeAnim = Animated.spring(progress, {
        toValue: 1,
        stiffness: 420,
        damping: 38,
        mass: 1,
        velocity: Math.max(-4, Math.min(4, -velocity / span)),
      });
      void activeAnim.start();
    },
    onPanResponderTerminate: () => {
      dragging = false;
      if (!options.open()) return;
      if (motionReduced()) {
        progress.set(1);
      } else {
        stopAnim();
        activeAnim = Animated.spring(progress, { toValue: 1, stiffness: 420, damping: 38, mass: 1 });
        void activeAnim.start();
      }
    },
  });

  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const surfaceTransform = (): ViewStyle["transform"] | undefined => {
    if (motionReduced()) return undefined;
    const edge = options.edge();
    const span = Math.max(180, options.extent());
    if (edge === "bottom") {
      return [{ translateY: progress.interpolate({ inputRange: [0, 1, 1.08], outputRange: [span, 0, -span * 0.08] }) }];
    }
    if (edge === "left") {
      return [{ translateX: progress.interpolate({ inputRange: [0, 1, 1.08], outputRange: [-span, 0, span * 0.08] }) }];
    }
    if (edge === "right") {
      return [{ translateX: progress.interpolate({ inputRange: [0, 1, 1.08], outputRange: [span, 0, -span * 0.08] }) }];
    }
    return [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
    ];
  };

  const surfaceOpacity = (): number | AnimatedNode => {
    if (motionReduced() || options.edge() === "center") {
      return progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" });
    }
    // Edge sheets & drawers remain solid and opaque while sliding from off-screen.
    return 1;
  };

  return {
    present,
    progress,
    backdropOpacity,
    surfaceTransform,
    surfaceOpacity,
    panHandlers: panResponder.panHandlers,
  };
}
