import { Animated, View, cleanup, createAnimatedValue, effect, signal, untracked,
  type CompositeAnimation, type ViewStyle } from "nsh";
import { MOTION_DURATION, MOTION_EASE_DRAWER_BEZIER, MOTION_EASE_STANDARD_BEZIER, motionReduced } from "./motion";

/** Measured layout box for one tab inside a tablist container. */
export interface CapsuleFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Selection indicator shared by tabs with measured label frames.
 * - Same-row switches stretch the leading edge first while compressing height
 *   by 15% (`scaleY: 0.85`), then spring the trailing edge and height back into
 *   the target frame while preserving concentric border radii.
 * - Multi-line wrapped switches exit through the old row edge and enter from
 *   the new row edge instead of cutting diagonally across rows.
 * - Window resizes and locale width reflows snap silently with zero animation.
 * - Fully interruptible mid-flight; collapses to instant placement under Reduce Motion.
 */
export interface SelectionCapsuleProps {
  value: () => string;
  frames: () => Record<string, CapsuleFrame>;
  style: () => ViewStyle;
  mode?: "pill" | "underline";
  compact?: boolean;
  instantMotion?: boolean;
}

export function SelectionCapsule(props: SelectionCapsuleProps) {
  const mode = () => props.mode ?? "pill";
  const displayedBox = signal<CapsuleFrame | null>(null);
  const scaleX = createAnimatedValue(1);
  const scaleY = createAnimatedValue(1);
  const slideX = createAnimatedValue(0);
  const opacity = createAnimatedValue(1);

  let committedValue: string | null = null;
  let runSeq = 0;
  let inPhase1 = false;
  let activeAnim: CompositeAnimation | null = null;

  const stopFlight = () => {
    runSeq += 1;
    inPhase1 = false;
    activeAnim?.stop();
    activeAnim = null;
  };

  cleanup(stopFlight);

  effect(() => {
    const nextValue = props.value();
    if (!nextValue) {
      stopFlight();
      committedValue = null;
      displayedBox.set(null);
      return;
    }
    const allFrames = props.frames();
    const target = allFrames[nextValue] ?? null;

    if (!target || target.width <= 0 || target.height <= 0) {
      return;
    }

    const currentBox = untracked(displayedBox);
    const sameSelection = committedValue === nextValue;
    committedValue = nextValue;

    // A newly selected tab may shift its measured frame by 1-3 px while Phase 1
    // is stretching. Let Phase 1 finish; Phase 2 reads the updated target frame.
    if (sameSelection && inPhase1) {
      return;
    }

    // Initial mount, window resize, or locale width change -> static snap (Spec §4).
    if (!currentBox || sameSelection || motionReduced() || props.instantMotion) {
      stopFlight();
      scaleX.set(1);
      scaleY.set(1);
      slideX.set(0);
      opacity.set(1);
      displayedBox.set(target);
      return;
    }

    const from = currentBox;
    const sameRect =
      Math.abs(from.x - target.x) < 0.5 &&
      Math.abs(from.y - target.y) < 0.5 &&
      Math.abs(from.width - target.width) < 0.5 &&
      Math.abs(from.height - target.height) < 0.5;
    if (sameRect) return;

    stopFlight();
    const mySeq = runSeq;
    const sameRow = Math.abs(from.y - target.y) <= 4;

    if (sameRow) {
      inPhase1 = true;
      const fromCenter = from.x + from.width / 2;
      const targetCenter = target.x + target.width / 2;
      const startTx = fromCenter - targetCenter;
      const startSx = Math.max(0.2, from.width / target.width);

      // Anchor resting DOM box at target, then match `from` pixel-for-pixel via GPU transform.
      displayedBox.set(target);
      slideX.set(startTx);
      scaleX.set(startSx);
      scaleY.set(1);
      opacity.set(1);

      const totalMs = (props.compact ? MOTION_DURATION.capsuleMobile : MOTION_DURATION.capsuleDesktop);
      const stretchMs = Math.max(85, Math.round(totalMs * 0.34));
      const midTx = startTx * 0.42;
      const stretchSx = Math.min(1.26, Math.max(startSx, 1) * 1.14);

      const phase1Tracks: CompositeAnimation[] = [
        Animated.timing(slideX, {
          toValue: midTx,
          duration: stretchMs,
          easing: MOTION_EASE_DRAWER_BEZIER,
        }),
        Animated.timing(scaleX, {
          toValue: stretchSx,
          duration: stretchMs,
          easing: MOTION_EASE_DRAWER_BEZIER,
        }),
      ];
      if (mode() === "pill") {
        phase1Tracks.push(
          Animated.timing(scaleY, {
            toValue: 0.85,
            duration: stretchMs,
            easing: MOTION_EASE_DRAWER_BEZIER,
          }),
        );
      }

      activeAnim = Animated.parallel(phase1Tracks);
      void activeAnim.start(({ finished }) => {
        inPhase1 = false;
        if (!finished || runSeq !== mySeq) return;
        const latestTarget = untracked(() => props.frames()[nextValue]) ?? target;
        if (latestTarget !== target) displayedBox.set(latestTarget);
        const phase2Tracks: CompositeAnimation[] = [
          Animated.spring(slideX, { toValue: 0, stiffness: 380, damping: 34, mass: 1 }),
          Animated.spring(scaleX, { toValue: 1, stiffness: 380, damping: 34, mass: 1 }),
        ];
        if (mode() === "pill") {
          phase2Tracks.push(
            Animated.spring(scaleY, { toValue: 1, stiffness: 380, damping: 34, mass: 1 }),
          );
        }
        activeAnim = Animated.parallel(phase2Tracks);
        void activeAnim.start();
      });
      return;
    }

    // Cross-row switch (wrapped tabs): exit from old row edge, enter from new row edge.
    inPhase1 = true;
    const movingDown = target.y > from.y;
    const exitOffset = movingDown ? 18 : -18;
    const enterOffset = movingDown ? -18 : 18;
    scaleX.set(1);
    scaleY.set(1);
    activeAnim = Animated.parallel([
      Animated.timing(slideX, {
        toValue: exitOffset,
        duration: 90,
        easing: MOTION_EASE_STANDARD_BEZIER,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 90,
        easing: MOTION_EASE_STANDARD_BEZIER,
      }),
    ]);
    void activeAnim.start(({ finished }) => {
      inPhase1 = false;
      if (!finished || runSeq !== mySeq) return;
      const latestTarget = untracked(() => props.frames()[nextValue]) ?? target;
      displayedBox.set(latestTarget);
      slideX.set(enterOffset);
      activeAnim = Animated.parallel([
        Animated.timing(slideX, {
          toValue: 0,
          duration: (props.compact ? 220 : 170),
          easing: MOTION_EASE_DRAWER_BEZIER,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 140,
          easing: MOTION_EASE_STANDARD_BEZIER,
        }),
      ]);
      void activeAnim.start();
    });
  });

  return (
    <If when={displayedBox()}>
      {box => (
        <View
          focusable={false}
          accessibilityElementsHidden
          style={[
            mode() === "underline"
              ? {
                  pointerEvents: "none",
                  position: "absolute",
                  bottom: -1,
                  left: box().x,
                  width: box().width,
                  height: 2,
                  opacity,
                  transform: [{ translateX: slideX }, { scaleX }],
                }
              : {
                  pointerEvents: "none",
                  position: "absolute",
                  top: box().y,
                  left: box().x,
                  width: box().width,
                  height: box().height,
                  opacity,
                  transform: [{ translateX: slideX }, { scaleX }, { scaleY }],
                },
            props.style(),
          ]}
        />
      )}
    </If>
  );
}
