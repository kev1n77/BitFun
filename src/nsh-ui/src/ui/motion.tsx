// Motion, layout transition, and spinner primitives backed by NSH's native
// LayoutAnimation, createMotion, ShaderTransition, and Canvas animations.
// Follows Emil Kowalski & Apple Fluid Interfaces craft discipline:
// - GPU-composited transitions (`transform`, `opacity`) and color-only paint fades (never `box-shadow`).
// - Strong custom ease-out curves (`cubic-bezier(0.23, 1, 0.32, 1)`) — never `ease-in` on UI.
// - Subtle tactile press feedback (`scale(0.97)`).
// - Origin-aware popover entrances and non-uniform sub-300ms stagger waves.
// - Instant primary scene switching (100+/day navigation never blocks behind ShaderTransition).

import {
  Animated,
  Canvas,
  Easing,
  LayoutAnimation,
  PanResponder,
  ShaderTransition,
  Text,
  View,
  cleanup,
  computed,
  createAnimatedValue,
  createMotion,
  effect,
  lifecycle,
  platform,
  reduceMotion,
  shadersAvailable,
  signal,
  untracked,
  type Align,
  type AnimatedNode,
  type CompositeAnimation,
  type Easing as EasingType,
  type JSX,
  type LayoutAnimationConfig,
  type Motion,
  type MotionName,
  type MotionSpec,
  type Placement,
  type StyleProp,
  type TextStyle,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { Collapsible } from "nsh/base";
import { backendConnection, windowShellId } from "../bridge";
import { formatDuration } from "../format";
import { compactLayout, palette, radii } from "../theme";

/** Standard strong ease-out cubic-bezier tuple for NSH `createMotion` / `Animated`. */
export const MOTION_EASE_STANDARD_BEZIER: [number, number, number, number] = [0.23, 1, 0.32, 1];

/** Smooth symmetrical cubic-bezier tuple for on-screen moves & morphs. */
export const MOTION_EASE_SMOOTH_BEZIER: [number, number, number, number] = [0.77, 0, 0.175, 1];

/** iOS-style drawer / sheet deceleration tuple. */
export const MOTION_EASE_DRAWER_BEZIER: [number, number, number, number] = [0.32, 0.72, 0, 1];

/** Standard decelerating ease-out curve (`--ease-standard`). */
export const MOTION_EASE_STANDARD = "cubic-bezier(0.23, 1, 0.32, 1)" as const;

/** Smooth symmetrical curve for folds, accordions, and on-screen morphs (`--ease-smooth`). */
export const MOTION_EASE_SMOOTH = "cubic-bezier(0.77, 0, 0.175, 1)" as const;

/** iOS-like sheet / drawer deceleration curve (`--ease-drawer`). */
export const MOTION_EASE_DRAWER = "cubic-bezier(0.32, 0.72, 0, 1)" as const;

/** Crisp decelerating exit curve (never `ease-in`; pairs with shorter exit durations). */
export const MOTION_EASE_EXIT = "cubic-bezier(0.23, 1, 0.32, 1)" as const;

/** Critically damped default UI spring (Apple damping ratio ~1.0, no bounce). */
export const MOTION_SPRING_DEFAULT = {
  stiffness: 320,
  damping: 36,
  mass: 1,
} as const;

/** Snappy critically damped UI spring for compact controls. */
export const MOTION_SPRING_SNAPPY = {
  stiffness: 420,
  damping: 41,
  mass: 1,
} as const;

/** Critically damped spring for accordion / thinking / tool-card height disclosures (~250ms settle, zero overshoot). */
export const MOTION_SPRING_DISCLOSURE = {
  stiffness: 360,
  damping: 34,
  mass: 1,
} as const;

/**
 * True inside the deterministic headless `nsh test` host (non-web OS + dev
 * fixture connection + host-page shell). Used to skip infinite UI-thread loops
 * and settle height-reveal unmount transitions synchronously in tests, while
 * keeping full native & web animations on desktop, mobile, and browser targets.
 */
export function isHeadlessMotionSync(): boolean {
  return (
    platform.os !== "web" &&
    windowShellId() === "host-page" &&
    backendConnection().kind === "dev"
  );
}

/** Duration (ms) for calm opacity-only transitions under OS Reduce Motion. */
export const REDUCED_MOTION_FADE_MS = 150;

/**
 * Reactive system Reduce Motion flag. When enabled, all motion helpers strip
 * spatial displacement and scaling, keeping state clarity via a calm ~150ms
 * opacity fade instead of abrupt cuts.
 */
export function motionReduced(): boolean {
  return reduceMotion();
}

/**
 * Platform-calibrated duration (ms): phone/compact layouts receive full spatial
 * travel timing while desktop runs at ~2/3 and keyboard-triggered actions trim
 * further. Collapses to `REDUCED_MOTION_FADE_MS` when Reduce Motion is active.
 */
export function motionDuration(
  mobileMs: number,
  opts?: { desktopMs?: number; trigger?: "pointer" | "keyboard" },
): number {
  if (motionReduced()) return REDUCED_MOTION_FADE_MS;
  const base = compactLayout() ? mobileMs : (opts?.desktopMs ?? Math.round((mobileMs * 2) / 3));
  return opts?.trigger === "keyboard" && !compactLayout() ? Math.round(base * 0.72) : base;
}

/** Shared screen-coordinate rectangle returned by `measureViewRect`. */
export interface MeasuredRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Measures a view's window-relative rectangle for FLIP / shared-element transitions. */
export async function measureViewRect(node: ViewRef | null | undefined): Promise<MeasuredRect | null> {
  if (!node) return null;
  try {
    const measured = await node.measure();
    if (!measured || measured.bounds.size.width <= 0 || measured.bounds.size.height <= 0) return null;
    return {
      x: measured.pagePosition.x,
      y: measured.pagePosition.y,
      width: measured.bounds.size.width,
      height: measured.bounds.size.height,
    };
  } catch {
    return null;
  }
}

function reducedOpacitySpec(
  from = 0,
  to = 1,
  duration: number = REDUCED_MOTION_FADE_MS,
): MotionSpec {
  return {
    keyframes: { opacity: [from, to] },
    duration,
    easing: MOTION_EASE_STANDARD_BEZIER,
    ignoreReduceMotion: true,
  };
}

/** Shared duration scale in milliseconds across desktop and mobile surfaces. */
export const MOTION_DURATION = {
  instant: 80,
  fast: 140,
  reducedFade: REDUCED_MOTION_FADE_MS,
  popover: 200,
  menuIn: 240,
  menuInMobile: 360,
  menuOut: 170,
  drawerOut: 220,
  base: 200,
  contentSwap: 200,
  drawerIn: 280,
  sheetInDesktop: 240,
  sheetOutDesktop: 160,
  sheetInMobile: 420,
  sheetOutMobile: 260,
  capsuleDesktop: 280,
  capsuleMobile: 410,
  lightboxDesktop: 280,
  lightboxMobile: 420,
  lightboxOut: 190,
  /** Session transcript dissolve-out before mounting the next session (ms). */
  sessionFadeOutDesktop: 110,
  sessionFadeOutMobile: 140,
  /** Session transcript dissolve-in once the next session is ready (ms). */
  sessionFadeInDesktop: 165,
  sessionFadeInMobile: 210,
  /** Grace window before surfacing a loading placeholder on slow/remote session loads (ms). */
  sessionLoadingGrace: 280,
  staggerStep: 25,
  toast: 220,
  slow: 360,
  loop: 680,
} as const;

export type PaintTransitionStyle = Pick<
  ViewStyle,
  "transitionProperty" | "transitionDuration" | "transitionTimingFunction"
>;

/**
 * Paint-only transition style for sweeping rows, inputs, and non-scaling surfaces.
 * Intentionally excludes `box-shadow` (avoids per-frame shadow repaints).
 */
export function paintTransition(
  ms: number = MOTION_DURATION.fast,
  easing: ViewStyle["transitionTimingFunction"] = MOTION_EASE_STANDARD,
): PaintTransitionStyle {
  return {
    transitionProperty: "background-color, border-color, color, opacity",
    transitionDuration: Math.max(0, ms),
    transitionTimingFunction: easing,
  };
}

/**
 * GPU-friendly transition style for discrete pressable controls (`Button`,
 * `IconButton`, `PillChip`, `SegmentedTabs`, etc.) pairing color/opacity fades
 * with tactile `transform` press response (drops `transform` under Reduce Motion).
 */
export function pressTransition(
  ms: number = MOTION_DURATION.fast,
  easing: ViewStyle["transitionTimingFunction"] = MOTION_EASE_STANDARD,
): PaintTransitionStyle {
  if (motionReduced()) {
    return paintTransition(Math.min(ms, REDUCED_MOTION_FADE_MS), easing);
  }
  return {
    transitionProperty: "transform, background-color, border-color, color, opacity",
    transitionDuration: Math.max(0, ms),
    transitionTimingFunction: easing,
  };
}

/**
 * Tactile `:active` press style (`scale(0.97)` by default).
 * Under Reduce Motion, preserves color/paint feedback without scaling.
 */
export function tactileActiveStyle(scale = 0.97, extra?: ViewStyle): ViewStyle {
  if (motionReduced()) return extra ? { ...extra } : {};
  return { transform: [{ scale }], ...extra };
}

export type LayoutPresetName = "easeInEaseOut" | "spring" | "linear";

const LAYOUT_EASE_OUT_CONFIG: LayoutAnimationConfig = {
  duration: 180,
  create: { type: "easeOut", property: "opacity", duration: 140 },
  update: { type: "easeOut", duration: 180 },
  delete: { type: "easeOut", property: "opacity", duration: 120 },
};

const LAYOUT_SPRING_CONFIG: LayoutAnimationConfig = {
  duration: 200,
  create: { type: "easeOut", property: "opacity", duration: 140 },
  update: { type: "spring", springDamping: 1.0 },
  delete: { type: "easeOut", property: "opacity", duration: 120 },
};

/** Runs a snappy native layout transition for the next tree commit (no-op under Reduce Motion). */
export function animateLayout(
  onEnd?: () => void,
  preset: LayoutPresetName = "easeInEaseOut",
): void {
  if (motionReduced()) {
    onEnd?.();
    return;
  }
  const config =
    preset === "spring"
      ? LAYOUT_SPRING_CONFIG
      : preset === "linear"
        ? LayoutAnimation.create(160, "linear", "opacity")
        : LAYOUT_EASE_OUT_CONFIG;
  LayoutAnimation.configureNext(config, onEnd);
}

export type EnterMotionKind = Extract<
  MotionName,
  "fadeInUp" | "fadeInDown" | "fadeInLeft" | "fadeInRight" | "zoomIn" | "popIn" | "fadeIn"
>;

function buildEnterSpec(
  kind: EnterMotionKind,
  duration: number,
  delay: number,
  easing: EasingType = MOTION_EASE_STANDARD_BEZIER,
): MotionSpec {
  switch (kind) {
    case "zoomIn":
      return {
        keyframes: { opacity: [0, 1], scale: [0.96, 1] },
        duration,
        delay,
        easing,
      };
    case "popIn":
      return {
        keyframes: { opacity: [0, 1], scale: [0.95, 1], translateY: [4, 0] },
        duration,
        delay,
        easing,
      };
    case "fadeInDown":
      return {
        keyframes: { opacity: [0, 1], translateY: [-5, 0], scale: [0.97, 1] },
        duration,
        delay,
        easing,
      };
    case "fadeInUp":
      return {
        keyframes: { opacity: [0, 1], translateY: [6, 0] },
        duration,
        delay,
        easing,
      };
    case "fadeInLeft":
      return {
        keyframes: { opacity: [0, 1], translateX: [-6, 0] },
        duration,
        delay,
        easing,
      };
    case "fadeInRight":
      return {
        keyframes: { opacity: [0, 1], translateX: [6, 0] },
        duration,
        delay,
        easing,
      };
    case "fadeIn":
    default:
      return {
        keyframes: { opacity: [0, 1] },
        duration,
        delay,
        easing,
      };
  }
}

/**
 * Creates a crisp Emil-tuned entrance motion handle (`scale: 0.96→1`, `4–6px`
 * nudge, strong `cubic-bezier(0.23, 1, 0.32, 1)` ease-out). Collapses to a
 * calm 150ms opacity fade when Reduce Motion is enabled.
 */
export function enterMotion(
  kind: EnterMotionKind = "fadeIn",
  duration: number = MOTION_DURATION.fast,
  delay = 0,
): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  return createMotion({
    enter: buildEnterSpec(kind, duration, delay),
  });
}

/** Keeps an in-tree popup mounted until its native opacity/progress animation finishes. */
export function createPopupFade(
  isOpen: () => boolean,
  enterDuration: number | (() => number) = MOTION_DURATION.base,
  exitDuration: number | (() => number) = MOTION_DURATION.fast,
  easing: EasingType = MOTION_EASE_STANDARD_BEZIER,
) {
  const present = signal(false);
  // Closed row menus should not allocate a native animation node until first use.
  let opacity: ReturnType<typeof createAnimatedValue> | undefined;
  const fadeValue = () => opacity ??= createAnimatedValue(0);
  effect(() => {
    const opening = isOpen();
    if (opening) present.set(true);
    else if (!untracked(present)) return;
    const reduced = motionReduced();
    const enterMs = typeof enterDuration === "function" ? enterDuration() : enterDuration;
    const exitMs = typeof exitDuration === "function" ? exitDuration() : exitDuration;
    const fade = Animated.timing(fadeValue(), {
      toValue: opening ? 1 : 0,
      duration: reduced ? REDUCED_MOTION_FADE_MS : opening ? enterMs : exitMs,
      easing: reduced ? MOTION_EASE_STANDARD_BEZIER : easing,
    });
    void fade.start(({ finished }) => {
      if (finished && !opening && !isOpen()) present.set(false);
    });
    return () => fade.stop();
  });
  return { present, get opacity() { return fadeValue(); } };
}

/**
 * Trigger-anchored menu/select transform derived from a single `0 -> 1 -> 0`
 * popup progress value so opening and closing trace the exact same corner path
 * and stay 100% interruptible mid-flight. Returns `undefined` under Reduce Motion.
 */
export function popupMenuTransform(
  progress: AnimatedNode | null | undefined,
  placement: Placement = "bottom",
): ViewStyle["transform"] | undefined {
  if (!progress || motionReduced()) return undefined;
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.90, 1] });
  if (placement === "top") {
    return [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
      { scale },
    ];
  }
  if (placement === "left") {
    return [
      { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
      { scale },
    ];
  }
  if (placement === "right") {
    return [
      { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) },
      { scale },
    ];
  }
  return [
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) },
    { scale },
  ];
}

/**
 * Lightweight per-row opacity fade for menu/select rows emerging shortly after
 * the panel expands (~55% visual progress, 25ms intervals, capped at first 8
 * rows so long menus stay snappy and never delay pointer clicks).
 */
export function createMenuItemStaggerOpacity(
  index: () => number,
  open: () => boolean,
  skip?: () => boolean,
): () => number | AnimatedNode {
  let value: ReturnType<typeof createAnimatedValue> | undefined;
  let startedForOpen = false;
  const ensure = (initial: number) => (value ??= createAnimatedValue(initial));

  effect(() => {
    const isOpen = open();
    const shouldSkip = Boolean(skip?.()) || motionReduced() || isHeadlessMotionSync();
    const idx = untracked(index);
    if (!isOpen) {
      startedForOpen = false;
      return;
    }
    if (shouldSkip || idx >= 8) {
      if (value) value.set(1);
      startedForOpen = true;
      return;
    }
    if (startedForOpen) return;
    startedForOpen = true;
    const node = ensure(0);
    node.set(0);
    const delay = 80 + idx * MOTION_DURATION.staggerStep;
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(node, {
        toValue: 1,
        duration: 110,
        easing: MOTION_EASE_STANDARD_BEZIER,
      }),
    ]);
    void anim.start();
    return () => anim.stop();
  });

  return () => {
    if (motionReduced() || isHeadlessMotionSync() || Boolean(skip?.()) || index() >= 8) return 1;
    return value ?? 1;
  };
}

/**
 * Shared gliding row highlight pill behind menu / select items.
 * Tracks hover and keyboard focus via GPU `translateY` (`ease-in-out`) so the
 * highlight glides fluidly between rows instead of snapping row-by-row.
 */
export function SlidingRowHighlight(props: {
  activeRect: () => { y: number; height: number } | null;
  backgroundColor: () => string;
  radius?: number;
}) {
  const pillY = createAnimatedValue(0);
  const pillOpacity = createAnimatedValue(0);
  const pillHeight = signal(0);
  const pillRef = signal<ViewRef | null>(null);
  let hadVisible = false;
  let activeMove: CompositeAnimation | null = null;
  let activeFade: CompositeAnimation | null = null;

  cleanup(() => {
    activeMove?.stop();
    activeFade?.stop();
  });

  effect(() => {
    const rect = props.activeRect();
    const instant = motionReduced() || isHeadlessMotionSync();
    if (!rect || rect.height <= 0) {
      hadVisible = false;
      activeFade?.stop();
      if (instant) {
        pillOpacity.set(0);
      } else {
        activeFade = Animated.timing(pillOpacity, {
          toValue: 0,
          duration: 80,
          easing: MOTION_EASE_STANDARD_BEZIER,
        });
        void activeFade.start();
      }
      return;
    }

    if (!hadVisible || instant) {
      activeMove?.stop();
      activeFade?.stop();
      pillY.set(rect.y);
      pillHeight.set(rect.height);
      pillOpacity.set(1);
      hadVisible = true;
      return;
    }

    activeMove?.stop();
    activeMove = Animated.timing(pillY, {
      toValue: rect.y,
      duration: 115,
      easing: MOTION_EASE_SMOOTH_BEZIER,
    });
    void activeMove.start();

    if (untracked(pillHeight) !== rect.height) {
      pillRef()?.animateLayout({
        type: "easeInEaseOut",
        duration: 115,
      });
      pillHeight.set(rect.height);
    }

    activeFade?.stop();
    pillOpacity.set(1);
  });

  return (
    <View
      ref={el => pillRef.set(el)}
      focusable={false}
      accessibilityElementsHidden
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: pillHeight(),
        borderRadius: props.radius ?? radii.sm,
        borderCurve: "continuous",
        backgroundColor: props.backgroundColor(),
        opacity: pillOpacity,
        transform: [{ translateY: pillY }],
        pointerEvents: "none",
        ...paintTransition(115),
      }}
    />
  );
}

/** Measured layout box for one tab inside a tablist container. */
export interface CapsuleFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Shared liquid selection capsule for `SegmentedTabs`, `TabGroup`, and
 * `UnderlineTabs` (Spec §2g / §2h):
 * - Same-row switches stretch the leading edge first while compressing height
 *   by 15% (`scaleY: 0.85`), then spring the trailing edge and height back into
 *   the target frame while preserving concentric border radii.
 * - Multi-line wrapped switches exit through the old row edge and enter from
 *   the new row edge instead of cutting diagonally across rows.
 * - Window resizes and locale width reflows snap silently with zero animation.
 * - Fully interruptible mid-flight; collapses to instant placement under Reduce Motion.
 */
export function SelectionCapsule(props: {
  value: () => string;
  frames: () => Record<string, CapsuleFrame>;
  style: () => ViewStyle;
  mode?: "pill" | "underline";
}) {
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
    if (!currentBox || sameSelection || motionReduced() || isHeadlessMotionSync()) {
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

      const totalMs = motionDuration(MOTION_DURATION.capsuleMobile, {
        desktopMs: MOTION_DURATION.capsuleDesktop,
      });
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
          duration: motionDuration(220, { desktopMs: 170 }),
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

/**
 * Tracks directional index movement (`1` = right/next, `-1` = left/prev, `0` = same)
 * for sibling tabs so `SmoothSwap` enters content from the selected tab's side.
 */
export function createDirectionTracker(
  orderedKeys: () => ReadonlyArray<string>,
  currentKey: () => string,
): () => -1 | 0 | 1 {
  const direction = signal<-1 | 0 | 1>(0);
  let lastKey = untracked(currentKey);
  effect(() => {
    const next = currentKey();
    if (next === lastKey) return;
    const list = untracked(orderedKeys);
    const prevIdx = list.indexOf(lastKey);
    const nextIdx = list.indexOf(next);
    lastKey = next;
    if (prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx) {
      direction.set(nextIdx > prevIdx ? 1 : -1);
    } else {
      direction.set(0);
    }
  });
  return direction;
}

export type SheetEdge = "bottom" | "left" | "right" | "center";

export interface SheetMotionOptions {
  open: () => boolean;
  edge: () => SheetEdge;
  /** Full slide distance in px (sheet height for bottom, drawer width for left/right). */
  extent: () => number;
  /** Keep mounted during exit animation even in headless test host (for in-tree overlays). */
  animateHeadlessExit?: boolean;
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
      const wasPresent = untracked(present);
      if (!wasPresent) {
        stopAnim();
        progress.set(0);
        present.set(true);
      }
      if (dragging) return;
      const edge = untracked(options.edge);
      const enterMs = motionReduced()
        ? REDUCED_MOTION_FADE_MS
        : edge === "center"
          ? motionDuration(340, { desktopMs: MOTION_DURATION.sheetInDesktop })
          : motionDuration(MOTION_DURATION.sheetInMobile, { desktopMs: MOTION_DURATION.drawerIn });
      runTo(1, enterMs);
      return;
    }

    if (!untracked(present)) return;
    if (isHeadlessMotionSync() && !options.animateHeadlessExit) {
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
        : motionDuration(MOTION_DURATION.sheetOutMobile, { desktopMs: MOTION_DURATION.drawerOut });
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

export function dockedPaneEnterSpec(edge: "left" | "right" | "bottom"): MotionSpec {
  if (motionReduced()) {
    return reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS);
  }
  const keyframes: MotionSpec["keyframes"] =
    edge === "bottom"
      ? { opacity: [0, 1], translateY: [44, 0] }
      : edge === "left"
        ? { opacity: [0, 1], translateX: [-44, 0] }
        : { opacity: [0, 1], translateX: [44, 0] };
  return {
    keyframes,
    duration: motionDuration(340, { desktopMs: 260 }),
    easing: MOTION_EASE_DRAWER_BEZIER,
  };
}

/**
 * In-panel glide for docked inspector panes (`AuxPane`) so the docked width
 * slot settles immediately without layout-width reflow while content glides in
 * cleanly from its docked edge (`left`, `right`, or `bottom`).
 */
export function dockedPaneEnterMotion(edge: "left" | "right" | "bottom"): Motion {
  return createMotion({ enter: dockedPaneEnterSpec(edge) });
}

/** The card settles into place while the native dialog layer fades. */
export function modalEnterMotion(): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  return createMotion({
    enter: {
      keyframes: { opacity: [0, 1], scale: [0.96, 1], translateY: [6, 0] },
      duration: motionDuration(360, { desktopMs: MOTION_DURATION.sheetInDesktop }),
      easing: MOTION_EASE_DRAWER_BEZIER,
    },
  });
}

/** Translation of a drawer or bottom sheet inside its fading dialog layer. */
export function drawerEnterMotion(edge: "left" | "right" | "bottom" = "left"): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  const keyframes: MotionSpec["keyframes"] =
    edge === "bottom"
      ? { translateY: [24, 0] }
      : edge === "right"
        ? { translateX: [24, 0] }
        : { translateX: [-24, 0] };
  return createMotion({
    enter: {
      keyframes,
      duration: motionDuration(MOTION_DURATION.sheetInMobile, { desktopMs: MOTION_DURATION.drawerIn }),
      easing: MOTION_EASE_DRAWER_BEZIER,
    },
  });
}

/**
 * Resolves the trigger-anchored CSS `transformOrigin` for a popover or menu
 * based on its effective `<Overlay>` `placement` and `align`.
 */
export function popoverOrigin(
  placement: Placement = "bottom",
  align: Align = "start",
): string {
  if (placement === "top") {
    if (align === "end") return "bottom right";
    if (align === "center") return "bottom center";
    return "bottom left";
  }
  if (placement === "left") {
    if (align === "end") return "right bottom";
    if (align === "start") return "right top";
    return "right center";
  }
  if (placement === "right") {
    if (align === "end") return "left bottom";
    if (align === "start") return "left top";
    return "left center";
  }
  if (align === "end") return "top right";
  if (align === "center") return "top center";
  return "top left";
}

/**
 * Origin-aware popover/menu transform (`scale: 0.96→1`, subtle
 * 4px directional nudge emerging from the trigger along `placement`).
 */
export function popoverEnterMotion(
  placement: Placement = "bottom",
  _align: Align = "start",
  duration: number = MOTION_DURATION.popover,
): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  const keyframes: MotionSpec["keyframes"] =
    placement === "top"
      ? { scale: [0.96, 1], translateY: [4, 0] }
      : placement === "left"
        ? { scale: [0.96, 1], translateX: [4, 0] }
        : placement === "right"
          ? { scale: [0.96, 1], translateX: [-4, 0] }
          : { scale: [0.96, 1], translateY: [-4, 0] };

  return createMotion({
    enter: {
      keyframes,
      duration,
      easing: MOTION_EASE_STANDARD_BEZIER,
    },
  });
}

/** Decelerating non-uniform delay steps (ms) so group entrances feel organic and stay <= 280ms. */
const NON_UNIFORM_STAGGER_DELAYS: ReadonlyArray<number> = [0, 34, 62, 84, 100];

function computeNonUniformDelay(index: number, maxIndex: number, stepMs: number): number {
  const cap = Math.max(0, Math.min(maxIndex, NON_UNIFORM_STAGGER_DELAYS.length - 1));
  const clamped = Math.max(0, Math.min(index, cap));
  const base = NON_UNIFORM_STAGGER_DELAYS[clamped] ?? 100;
  const ratio = stepMs > 0 ? Math.min(1.15, stepMs / 34) : 1;
  return Math.min(100, Math.round(base * ratio));
}

/**
 * Non-uniform staggered entrance for rare / first-run welcome moments (e.g.
 * `WelcomeStudio`). Shrinking delay gaps (`0, 34, 62, 84, 100ms`) with 180ms
 * duration keep total group entrance under 280ms. Collapses delays under Reduce Motion.
 */
export function nonUniformStaggerMotion(
  index: number,
  maxIndex = 4,
  kind: EnterMotionKind = "fadeInUp",
): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  const delay = computeNonUniformDelay(index, maxIndex, 34);
  return createMotion({
    enter: buildEnterSpec(kind, 180, delay),
  });
}

/**
 * Backwards-compatible staggered entrance upgraded to non-uniform decelerating
 * delays (capped at <= 100ms delay + 180ms duration = <= 280ms total).
 */
export function staggerEnterMotion(
  index: number,
  maxIndex = 4,
  kind: EnterMotionKind = "fadeInUp",
  stepMs = 34,
): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  const delay = computeNonUniformDelay(index, maxIndex, stepMs);
  return createMotion({
    enter: buildEnterSpec(kind, 180, delay),
  });
}

export interface SceneTransitionProps {
  value: string | number | boolean;
  duration?: number;
  /** Opt-in shader crossfade (off by default: 100+/day route switches stay instant). */
  animated?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: JSX.Element;
}

/**
 * Scene container wrapper. Renders instantaneously by default so high-frequency
 * primary navigation never stalls behind full-viewport shader snapshots; pass
 * `animated` only for rare, deliberate transition surfaces.
 */
export function SceneTransition(props: SceneTransitionProps) {
  return (
    <If
      when={Boolean(props.animated) && shadersAvailable()}
      else={
        <View style={[{ flex: 1, minWidth: 0, minHeight: 0 }, props.style]}>
          {props.children}
        </View>
      }
    >
      <ShaderTransition
        value={props.value}
        fallback="fade"
        duration={props.duration ?? MOTION_DURATION.fast}
        style={[{ flex: 1, minWidth: 0, minHeight: 0 }, props.style]}
      >
        {props.children}
      </ShaderTransition>
    </If>
  );
}

export interface SpinnerProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function Spinner(props: SpinnerProps) {
  return (
    <View
      style={{
        width: props.size ?? 14,
        height: props.size ?? 14,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        animationName: "spin",
        animationDuration: MOTION_DURATION.loop,
        animationTimingFunction: "linear",
        animationIterationCount: "infinite",
      }}
    >
      <Canvas
        style={{
          width: props.size ?? 14,
          height: props.size ?? 14,
          flexShrink: 0,
          pointerEvents: "none",
        }}
        draw={(cx, size) => {
          if (size.width <= 0 || size.height <= 0) return;
          const color = props.color ?? palette().accent;
          const sw = props.strokeWidth ?? 1.7;
          const cxMid = size.width / 2;
          const cyMid = size.height / 2;
          const r = Math.max(2, Math.min(cxMid, cyMid) - sw);
          cx.save();
          cx.lineCap = "round";
          cx.lineWidth = sw;
          cx.strokeStyle = palette().border;
          cx.beginPath();
          cx.arc(cxMid, cyMid, r, 0, Math.PI * 2);
          cx.stroke();
          cx.strokeStyle = color;
          cx.beginPath();
          cx.arc(cxMid, cyMid, r, -Math.PI / 2, Math.PI * 0.8);
          cx.stroke();
          cx.restore();
        }}
      />
    </View>
  );
}

export interface BrandSpinnerProps {
  size?: number;
  color?: string;
  variant?: "bars" | "matrix";
}

/** The working pulse's period (theme `motionTiming.pulse`, tuned for crisp orbital flow). */
const MATRIX_ORBIT_MS = 1400;
/** Clockwise ring index (0..7) for each cell of the 3×3 Bit Matrix; center cell (4) is -1. */
const MATRIX_CELL_RING_STEP: ReadonlyArray<number> = [
  0, 1, 2,
  7, -1, 3,
  6, 5, 4,
];
const MATRIX_SAMPLES = 16;
const MATRIX_INPUT_RANGE: number[] = Array.from({ length: MATRIX_SAMPLES + 1 }, (_, i) => i / MATRIX_SAMPLES);

function matrixCellWaveRanges(ringStep: number): { opacity: number[]; scale: number[] } {
  const opacity: number[] = [];
  const scale: number[] = [];
  if (ringStep < 0) {
    // Center anchor cell: soft breathing heartbeat twice per orbit.
    for (let i = 0; i <= MATRIX_SAMPLES; i += 1) {
      const t = i / MATRIX_SAMPLES;
      const wave = 0.5 - 0.5 * Math.cos(t * Math.PI * 4);
      opacity.push(Number((0.76 + 0.24 * wave).toFixed(3)));
      scale.push(Number((0.92 + 0.08 * wave).toFixed(3)));
    }
    return { opacity, scale };
  }
  const peak = ringStep / 8;
  for (let i = 0; i <= MATRIX_SAMPLES; i += 1) {
    const t = i / MATRIX_SAMPLES;
    // Directional clockwise wake: sharp leading edge, soft trailing tail.
    let delta = t - peak;
    if (delta < 0) delta += 1;
    // Leading head sits right at delta=0, trailing glow fades over delta in [0, 0.52].
    const trail = delta <= 0.52
      ? Math.pow(Math.cos((delta / 0.52) * (Math.PI / 2)), 1.6)
      : delta >= 0.9
        ? Math.pow(Math.cos(((1 - delta) / 0.1) * (Math.PI / 2)), 2)
        : 0;
    opacity.push(Number((0.22 + 0.78 * trail).toFixed(3)));
    scale.push(Number((0.74 + 0.32 * trail).toFixed(3)));
  }
  return { opacity, scale };
}

const MATRIX_WAVE_TABLES = MATRIX_CELL_RING_STEP.map(matrixCellWaveRanges);

/**
 * OpenBitFun brand loading indicator (`bars` 3-bar equalizer pulse or `matrix` 3×3
 * fluid clockwise orbital light wave). Runs natively on the UI thread with one
 * shared `AnimatedValue`, automatically pausing when hidden.
 */
export function BrandSpinner(props: BrandSpinnerProps) {
  const isMatrix = () => (props.variant ?? "bars") === "matrix";
  const phase = createAnimatedValue(0);
  let activeLoop: CompositeAnimation | null = null;
  const shouldRunMatrix = computed(
    () => isMatrix() && lifecycle() !== "background" && !isHeadlessMotionSync() && !motionReduced(),
  );

  effect(() => {
    if (shouldRunMatrix()) {
      phase.set(0);
      activeLoop = Animated.loop(
        Animated.timing(phase, {
          toValue: 1,
          duration: MATRIX_ORBIT_MS,
          easing: Easing.linear,
        }),
      );
      void activeLoop.start();
    } else if (activeLoop) {
      activeLoop.stop();
      activeLoop = null;
      phase.set(0);
    }
  });
  cleanup(() => {
    if (activeLoop) {
      activeLoop.stop();
      activeLoop = null;
    }
  });

  const cellNodes = MATRIX_WAVE_TABLES.map(table => ({
    opacity: phase.interpolate({ inputRange: MATRIX_INPUT_RANGE, outputRange: table.opacity }),
    scale: phase.interpolate({ inputRange: MATRIX_INPUT_RANGE, outputRange: table.scale }),
  }));

  return (
    <If
      when={isMatrix()}
      else={
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            gap: Math.max(2, Math.round((props.size ?? 14) * 0.16)),
            height: props.size ?? 14,
          }}
        >
          <Each of={[0, 1, 2]} key={idx => idx}>
            {idx => (
              <View
                style={{
                  width: Math.max(2, Math.round((props.size ?? 14) * 0.18)),
                  height:
                    idx() === 1
                      ? Math.max(8, Math.round((props.size ?? 14) * 0.85))
                      : Math.max(5, Math.round((props.size ?? 14) * 0.56)),
                  borderRadius: radii.pill,
                  backgroundColor: props.color ?? palette().accent,
                  animationName: lifecycle() === "background" || motionReduced() ? "none" : "pulse",
                  animationDuration: MOTION_DURATION.loop,
                  animationDelay: idx() * 140,
                  animationTimingFunction: "ease-in-out",
                  animationIterationCount: "infinite",
                }}
              />
            )}
          </Each>
        </View>
      }
    >
      <View
        style={{
          width: props.size ?? 16,
          height: props.size ?? 16,
          flexShrink: 0,
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: Math.max(1.5, Math.round((props.size ?? 16) * 0.12)),
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Each of={[0, 1, 2, 3, 4, 5, 6, 7, 8]} key={cell => cell}>
          {cell => {
            const index = untracked(cell);
            const node = cellNodes[index]!;
            return (
              <View
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: Math.max(1, Math.round((props.size ?? 16) * 0.12)),
                  backgroundColor: props.color ?? palette().accent,
                  opacity: shouldRunMatrix() ? node.opacity : index === 4 ? 1 : 0.62,
                  scale: shouldRunMatrix() ? node.scale : 1,
                }}
              />
            );
          }}
        </Each>
      </View>
    </If>
  );
}

/**
 * Native UI-thread luminous flow for active streaming status labels ("Thinking…",
 * "Running", "Delegating", "Exploring"). Smoothly breathes text luminance between
 * `mutedColor` and `brightColor` while `active` is true, and settles cleanly to a
 * static palette color when inactive or hidden.
 */
export function ActiveFlowText(props: {
  active: boolean | (() => boolean);
  text: string | (() => string);
  mutedColor?: () => string;
  brightColor?: () => string;
  staticColor?: () => string;
  style?: StyleProp<TextStyle>;
}) {
  const pulse = createAnimatedValue(0);
  let activeLoop: CompositeAnimation | null = null;
  const isActive = computed(() => (typeof props.active === "function" ? props.active() : props.active));
  const animated = computed(
    () => isActive() && lifecycle() !== "background" && !isHeadlessMotionSync() && !motionReduced(),
  );

  effect(() => {
    if (animated()) {
      pulse.set(0);
      activeLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1,
            duration: 920,
            easing: Easing.inOut(Easing.sin),
          }),
          Animated.timing(pulse, {
            toValue: 0,
            duration: 920,
            easing: Easing.inOut(Easing.sin),
          }),
        ]),
      );
      void activeLoop.start();
    } else if (activeLoop) {
      activeLoop.stop();
      activeLoop = null;
      pulse.set(0);
    }
  });
  cleanup(() => {
    if (activeLoop) {
      activeLoop.stop();
      activeLoop = null;
    }
  });

  const animatedColor = computed<string | AnimatedNode>(() => {
    if (!animated()) {
      return props.staticColor ? props.staticColor() : (props.mutedColor ? props.mutedColor() : palette().textMuted);
    }
    const low = props.mutedColor ? props.mutedColor() : palette().textMuted;
    const high = props.brightColor ? props.brightColor() : palette().text;
    return pulse.interpolate({
      inputRange: [0, 1],
      outputRange: [low, high],
    });
  });

  const resolvedText = () => (typeof props.text === "function" ? props.text() : props.text);

  return (
    <Text style={[props.style, { color: animatedColor() }]}>
      {resolvedText()}
    </Text>
  );
}

/**
 * Shared live elapsed duration caption (`2s`, `3s`, …) anchored to a turn
 * or tool start timestamp so phase transitions (waiting → thinking → tool) keep
 * one continuous clock without resetting or vanishing.
 */
export function ElapsedDurationText(props: {
  startedAt?: () => number | undefined;
  active?: () => boolean;
  minSeconds?: number;
  prefix?: string;
  style?: StyleProp<TextStyle>;
}) {
  const mountedAt = Date.now();
  const minSeconds = props.minSeconds ?? 2;
  const originMs = () => {
    const reported = props.startedAt?.();
    return typeof reported === "number" && reported > 0 ? Math.min(reported, mountedAt) : mountedAt;
  };
  const elapsedSec = signal(Math.max(0, Math.floor((Date.now() - originMs()) / 1000)));
  let timer: ReturnType<typeof setInterval> | null = null;
  const stopTimer = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
  effect(() => {
    const running = props.active ? props.active() : true;
    if (!running) {
      stopTimer();
      return;
    }
    elapsedSec.set(Math.max(0, Math.floor((Date.now() - originMs()) / 1000)));
    if (timer === null) {
      timer = setInterval(() => {
        elapsedSec.set(Math.max(0, Math.floor((Date.now() - originMs()) / 1000)));
      }, 1000);
    }
  });
  cleanup(stopTimer);

  const visibleText = computed(() => {
    const running = props.active ? props.active() : true;
    if (!running || elapsedSec() < minSeconds) return "";
    const formatted = formatDuration(elapsedSec() * 1000);
    return formatted ? `${props.prefix ?? ""}${formatted}` : "";
  });

  return (
    <If when={visibleText()}>
      {text => {
        const reveal = subtleCrossfadeMotion();
        return (
          <Text
            style={[
              {
                fontVariant: ["tabular-nums"],
              },
              props.style,
              reveal.style,
            ]}
          >
            {text()}
          </Text>
        );
      }}
    </If>
  );
}

/**
 * Cohesive entrance for a newly arriving live conversation block (thinking row,
 * tool card, explore group, answer text segment, waiting row, or turn notice).
 */
export function liveBlockEnterMotion(opts?: {
  travel?: number;
  delay?: number;
  duration?: number;
}): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  const duration = opts?.duration ?? 185;
  const delay = opts?.delay ?? 0;
  const travel = opts?.travel ?? 5;
  return createMotion({
    enter: {
      keyframes: { opacity: [0, 1], translateY: [travel, 0] },
      duration,
      delay,
      easing: MOTION_EASE_STANDARD_BEZIER,
    },
  });
}

/** Gentle scale + opacity entrance for compact inline status badges & affordances. */
export function inlineStateEnterMotion(delay = 0): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0, 1, REDUCED_MOTION_FADE_MS) });
  }
  return createMotion({
    enter: {
      keyframes: { opacity: [0, 1], scale: [0.94, 1] },
      duration: MOTION_DURATION.popover,
      delay,
      easing: MOTION_EASE_STANDARD_BEZIER,
    },
  });
}

/**
 * In-place morph transition without remounting children: plays a subtle GPU
 * settle whenever `morphKey()` changes after initial mount (`skipInitial`
 * default true). Ideal for icon swaps (spinner → settled icon), verb changes
 * ("Running" → "Ran"), generated session titles, and Send ↔ Stop glyph swaps.
 */
export function MorphSlot(props: {
  morphKey: () => string;
  mode?: "rise" | "scale" | "fade";
  duration?: number;
  skipInitial?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: JSX.Element;
}) {
  const motion = createMotion();
  const initialSentinel = Symbol("morph-init");
  let previous: string | symbol = props.skipInitial === false ? initialSentinel : untracked(() => props.morphKey());

  effect(() => {
    const next = props.morphKey();
    if (next === previous) return;
    previous = next;
    if (isHeadlessMotionSync()) return;
    if (motionReduced()) {
      void motion.play(reducedOpacitySpec(0.45, 1, REDUCED_MOTION_FADE_MS));
      return;
    }
    const duration = props.duration ?? 150;
    const mode = props.mode ?? "rise";
    const keyframes =
      mode === "scale"
        ? { opacity: [0.3, 1], scale: [0.86, 1] }
        : mode === "fade"
          ? { opacity: [0.3, 1] }
          : { opacity: [0.28, 1], translateY: [2.5, 0] };
    void motion.play({
      keyframes,
      duration,
      easing: MOTION_EASE_STANDARD_BEZIER,
    });
  });

  return (
    <View style={[props.style, motion.style]}>
      {props.children}
    </View>
  );
}

/**
 * Spring-animated height disclosure backed by NSH's native `<Collapsible reveal>`.
 * Lazily mounts `content` only on the first open so collapsed transcript cards
 * never build heavy diff/markdown trees or fire detail loads ahead of time, while
 * keeping content mounted across smooth spring collapses on desktop/mobile/web.
 * Inner content fades in cleanly once the height reveal opens (~40% progress)
 * and dissolves rapidly on collapse so no stray border peeks out.
 */
export function SmoothDisclosure(props: {
  open: () => boolean;
  style?: StyleProp<ViewStyle>;
  contentGap?: number;
  contentStyle?: StyleProp<ViewStyle>;
  children: JSX.Element;
  content: () => JSX.Element;
}) {
  const openedOnce = signal(untracked(() => props.open()));
  const contentMotion = createMotion();
  let wasOpen = untracked(() => props.open());

  effect(() => {
    const isOpen = props.open();
    if (isOpen && !untracked(openedOnce)) {
      openedOnce.set(true);
    }
    if (isOpen !== wasOpen) {
      wasOpen = isOpen;
      if (!isHeadlessMotionSync()) {
        if (motionReduced()) {
          void contentMotion.play(reducedOpacitySpec(isOpen ? 0 : 1, isOpen ? 1 : 0, REDUCED_MOTION_FADE_MS));
        } else if (isOpen) {
          void contentMotion.play({
            keyframes: { opacity: [0, 1], translateY: [-8, 0] },
            delay: 30,
            duration: 200,
            easing: MOTION_EASE_DRAWER_BEZIER,
          });
        } else {
          // Dissolve inner content & rail slightly faster than the height spring
          // settles so no stray vertical border peeks out at the end of collapse.
          void contentMotion.play({
            keyframes: { opacity: [1, 0] },
            duration: 130,
            easing: MOTION_EASE_STANDARD_BEZIER,
          });
        }
      }
    }
  });

  const shouldReveal = () => !isHeadlessMotionSync() && !motionReduced();

  return (
    <Collapsible
      open={props.open()}
      reveal={shouldReveal()}
      revealSpring={MOTION_SPRING_DISCLOSURE}
      style={props.style}
      content={
        <If when={openedOnce()}>
          {() => (
            <View
              style={[
                props.contentGap ? { paddingTop: props.contentGap } : undefined,
                props.contentStyle,
                contentMotion.style,
              ]}
            >
              {props.content()}
            </View>
          )}
        </If>
      }
    >
      {props.children}
    </Collapsible>
  );
}

/**
 * GPU-composited chevron rotation (`0deg → 90deg` on `cubic-bezier(0.23, 1, 0.32, 1)`).
 * Replaces abrupt `chevron-right` / `chevron-down` icon swaps on collapsible rows.
 */
export function rotatingChevronStyle(expanded: boolean): ViewStyle {
  return {
    transform: [{ rotate: expanded ? "90deg" : "0deg" }],
    transitionProperty: motionReduced() ? "none" : "transform",
    transitionDuration: motionReduced() ? 0 : MOTION_DURATION.fast,
    transitionTimingFunction: MOTION_EASE_STANDARD,
  };
}

/**
 * Ultra-fast opacity-only settle (`0.86 → 1` over `110ms`) for scene/tab/page
 * swaps: readable and interactive immediately at `t = 0`, removing harsh binary
 * hard-cuts without introducing sluggish travel or layout shift.
 */
export function subtleCrossfadeMotion(): Motion {
  if (motionReduced()) {
    return createMotion({ enter: reducedOpacitySpec(0.65, 1, REDUCED_MOTION_FADE_MS) });
  }
  return createMotion({
    enter: {
      keyframes: { opacity: [0.86, 1] },
      duration: 110,
      easing: MOTION_EASE_STANDARD_BEZIER,
    },
  });
}

/**
 * Wraps a switching scene/tab/page body so every key change settles smoothly on the GPU.
 * When `direction` is non-zero (`1` = entering from right, `-1` = entering from left),
 * pairs a subtle directional slide (`12px`) with opacity fade so tab content enters from
 * the newly selected tab's side. Collapses to opacity-only under Reduce Motion.
 */
export function SmoothSwap(props: {
  swapKey: () => string;
  direction?: () => -1 | 0 | 1;
  skipInitial?: boolean;
  style?: StyleProp<ViewStyle>;
  children: (key: string) => JSX.Element;
}) {
  let mountCount = 0;
  return (
    <Each of={[props.swapKey()]} key={k => k}>
      {k => {
        const keyVal = untracked(k);
        const shouldAnimate = !(props.skipInitial && mountCount === 0);
        mountCount += 1;
        const dir = shouldAnimate ? untracked(() => props.direction?.() ?? 0) : 0;
        const travel = untracked(compactLayout) ? 64 : 18;
        const motion = !shouldAnimate
          ? null
          : dir !== 0 && !motionReduced()
            ? createMotion({
                enter: {
                  keyframes: {
                    opacity: [0.35, 1],
                    translateX: [dir * travel, 0],
                  },
                  duration: motionDuration(360, { desktopMs: 185 }),
                  easing: MOTION_EASE_DRAWER_BEZIER,
                },
              })
            : subtleCrossfadeMotion();
        return (
          <View style={[{ flex: 1, minWidth: 0, minHeight: 0, flexDirection: "column" }, props.style, motion?.style]}>
            {props.children(keyVal)}
          </View>
        );
      }}
    </Each>
  );
}

function RollingDigit(props: {
  text: string;
  animate: boolean;
  direction: 1 | -1;
  style?: StyleProp<TextStyle>;
}) {
  const motion =
    props.animate
      ? motionReduced()
        ? createMotion({ enter: reducedOpacitySpec(0.45, 1, REDUCED_MOTION_FADE_MS) })
        : createMotion({
            enter: {
              keyframes: {
                opacity: [0.15, 1],
                translateY: [props.direction > 0 ? 6 : -6, 0],
              },
              duration: 160,
              easing: MOTION_EASE_STANDARD_BEZIER,
            },
          })
      : null;
  return (
    <Text
      style={[
        {
          fontVariant: ["tabular-nums"],
        },
        props.style,
        motion?.style,
      ]}
    >
      {props.text}
    </Text>
  );
}

/**
 * Smooth in-place numeric ticker: initial value renders statically; subsequent
 * increments/decrements slide only the digits vertically inside a clipped box
 * while surrounding row labels stay completely still.
 */
export function RollingCount(props: {
  value: () => number;
  format?: (n: number) => string;
  style?: StyleProp<TextStyle>;
}) {
  let prev = untracked(() => props.value());
  let dir: 1 | -1 = 1;
  let tick = 0;
  const entry = computed(() => {
    const next = props.value();
    if (next !== prev) {
      dir = next >= prev ? 1 : -1;
      prev = next;
      tick += 1;
    }
    return {
      key: `${tick}:${next}`,
      text: props.format ? props.format(next) : String(next),
      animate: tick > 0,
      direction: dir,
    };
  });
  return (
    <View style={{ overflow: "hidden", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <Each of={[entry()]} key={item => item.key}>
        {item => (
          <RollingDigit
            text={item().text}
            animate={item().animate}
            direction={item().direction}
            style={props.style}
          />
        )}
      </Each>
    </View>
  );
}
