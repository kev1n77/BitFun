import { Canvas, cleanup, createAnimatedValue, effect, lifecycle, Path2D, reduceMotion, signal,
  type AnimatedNode, type CanvasNumber, type CanvasRenderingContext2D } from "nsh";
import { characterArtwork, characterIds, eggArtwork, logoArtwork, type VectorArtwork, type VectorNode, type CharacterId } from "./vectorArtwork";
import { subagentHatchClips, type HatchKeyframe } from "../../ui/src/brand/subagent/subagentHatchClips";
import { neutralMotionFrames, type MotionClip, type MotionPart } from "../../ui/src/brand/subagent/subagentMotion";

type Context = CanvasRenderingContext2D;
type Pose = { x: CanvasNumber; y: CanvasNumber; angle: CanvasNumber; sx: CanvasNumber; sy: CanvasNumber; opacity: CanvasNumber };
type NumericPose = { [K in keyof Pose]: number };
type ActorPose = Record<MotionPart, Pose>;
type NumericActorPose = Record<MotionPart, NumericPose>;
type Track = readonly { offset: number; pose: NumericPose }[];
const partNames = ["body", "lever", "face", "eyes"] as const;
const neutral: NumericPose = { x: 0, y: 0, angle: 0, sx: 1, sy: 1, opacity: 1 };
const actorAtRest: NumericActorPose = { body: neutral, lever: neutral, face: neutral, eyes: neutral };
const curve = [0.4, 0, 0.2, 1] as [number, number, number, number];
const fullTurn = Math.PI * 2;
const paths = new Map<string, Path2D>();

export { characterIds, type CharacterId };

function cachedPath(data: string) {
  let path = paths.get(data);
  if (!path) { path = new Path2D(data); paths.set(data, path); }
  return path;
}

function multiply(a: CanvasNumber, b: CanvasNumber): CanvasNumber {
  if (typeof a !== "number") return a.mul(b);
  return typeof b === "number" ? a * b : b.mul(a);
}

function paintVector(ctx: Context, node: VectorNode, alpha: CanvasNumber, inheritedFill = "none", ink?: string) {
  const a = node.attributes;
  const number = (key: string) => Number(a[key] ?? 0);
  const fill = a.fill ?? inheritedFill;
  const opacity = multiply(alpha, Number(a.opacity ?? 1));
  if (node.kind === "g") {
    for (const child of node.children) paintVector(ctx, child, opacity, fill, ink);
    return;
  }
  ctx.save();
  if (a.transform) {
    const [m11, m12, m21, m22, dx, dy] = a.transform.slice(7, -1).split(/\s+/u).map(Number);
    ctx.transform(m11, m12, m21, m22, dx, dy);
  }
  ctx.globalAlpha = opacity;
  const path = a.d ? cachedPath(a.d) : undefined;
  if (!path) {
    ctx.beginPath();
    if (node.kind === "rect") ctx.roundRect(number("x"), number("y"), number("width"), number("height"), number("rx"));
    else if (node.kind === "ellipse") ctx.ellipse(number("cx"), number("cy"), number("rx"), number("ry"), 0, 0, fullTurn);
    else if (node.kind === "circle") ctx.arc(number("cx"), number("cy"), number("r"), 0, fullTurn);
  }
  if (fill !== "none") {
    ctx.fillStyle = ink ?? fill;
    if (path) ctx.fill(path);
    else ctx.fill();
  }
  if (a.stroke && a.stroke !== "none") {
    ctx.strokeStyle = ink ?? a.stroke;
    ctx.lineWidth = Number(a["stroke-width"] ?? 1);
    ctx.lineCap = a["stroke-linecap"] === "round" ? "round" : "butt";
    if (path) ctx.stroke(path);
    else ctx.stroke();
  }
  ctx.restore();
}

function fit(ctx: Context, data: VectorArtwork, width: number, height: number) {
  const [x, y, w, h] = data.box;
  const scale = Math.min(width / w, height / h);
  ctx.translate((width - scale * w) / 2 - scale * x, (height - scale * h) / 2 - scale * y);
  ctx.scale(scale, scale);
}

function transform(ctx: Context, x: number, y: number, pose: Pose) {
  ctx.translate(x, y);
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.angle);
  ctx.scale(pose.sx, pose.sy);
  ctx.translate(-x, -y);
}

function actor(ctx: Context, source: VectorArtwork, pose: ActorPose, opacity: CanvasNumber) {
  const [stem, body, knob, eyes] = source.nodes;
  const stemBottom = Number(stem.attributes.y) + Number(stem.attributes.height);
  const y = Number(body.attributes.d?.match(/C[\d.]+ [\d.]+ [\d.]+ ([\d.]+) [\d.]+ \1H/u)?.[1] ?? 237);
  const eyeY = (Number(eyes.children[0].attributes.cy) + Number(eyes.children.at(-1)?.attributes.cy)) / 2;
  const eyeX = (Number(eyes.children[0].attributes.cx) + Number(eyes.children.at(-1)?.attributes.cx)) / 2;
  const alpha = multiply(opacity, pose.body.opacity);
  transform(ctx, 128, y, pose.body);
  ctx.save();
  transform(ctx, 128, stemBottom, pose.lever);
  paintVector(ctx, stem, multiply(alpha, pose.lever.opacity));
  ctx.restore();
  paintVector(ctx, body, alpha);
  ctx.save();
  transform(ctx, 128, stemBottom, pose.lever);
  paintVector(ctx, knob, multiply(alpha, pose.lever.opacity));
  ctx.restore();
  transform(ctx, eyeX, eyeY, pose.face);
  transform(ctx, eyeX, eyeY, pose.eyes);
  paintVector(ctx, eyes, multiply(alpha, multiply(pose.face.opacity, pose.eyes.opacity)));
}

function parsePose(frame: HatchKeyframe, percentBase: number): NumericPose {
  const pose = { ...neutral, opacity: frame.opacity ?? 1 };
  for (const [, operation, args] of (frame.transform ?? "").matchAll(/(translate[XY]?|rotate|scale[XY]?)\(([^)]+)\)/gu)) {
    const parts = args.split(/[,\s]+/u);
    const dimension = (part: string) => Number.parseFloat(part) * (part.endsWith("%") ? percentBase / 100 : 1);
    const a = dimension(parts[0]);
    const b = parts[1] === undefined ? undefined : dimension(parts[1]);
    switch (operation) {
      case "translate": pose.x = a; pose.y = b ?? 0; break;
      case "translateX": pose.x = a; break;
      case "translateY": pose.y = a; break;
      case "rotate": pose.angle = a * Math.PI / 180; break;
      case "scale": pose.sx = a; pose.sy = b ?? a; break;
      case "scaleX": pose.sx = a; break;
      case "scaleY": pose.sy = a; break;
    }
  }
  return pose;
}

function framesToTrack(frames: readonly HatchKeyframe[], initial?: NumericPose, percentBase = 0): Track {
  return frames.map((frame, index) => ({ offset: frame.offset ?? index / (frames.length - 1),
    pose: index === 0 && initial ? initial : parsePose(frame, percentBase) }));
}

function trackPose(track: Track, clock: AnimatedNode): Pose {
  const inputRange = track.map(frame => frame.offset);
  const channel = (key: keyof Pose) => {
    const outputRange = track.map(frame => frame.pose[key]);
    return outputRange.every(value => value === outputRange[0]) ? outputRange[0] : clock.interpolate({ easing: curve, inputRange, outputRange });
  };
  return { x: channel("x"), y: channel("y"), angle: channel("angle"), sx: channel("sx"), sy: channel("sy"), opacity: channel("opacity") };
}

function cubic(t: number, a: number, b: number) {
  return 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
}

function trackSnapshot(track: Track, position: number): NumericPose {
  const from = track.findLast(frame => frame.offset <= position) ?? track[0];
  const to = track.find(frame => frame.offset > position);
  if (!to) return from.pose;
  const x = (position - from.offset) / (to.offset - from.offset);
  let min = 0;
  let max = 1;
  for (let step = 0; step < 15; step++) {
    const mid = (min + max) / 2;
    if (cubic(mid, curve[0], curve[2]) < x) min = mid;
    else max = mid;
  }
  const y = cubic((min + max) / 2, curve[1], curve[3]);
  const channel = (key: keyof Pose) => from.pose[key] + (to.pose[key] - from.pose[key]) * y;
  return { x: channel("x"), y: channel("y"), angle: channel("angle"), sx: channel("sx"), sy: channel("sy"), opacity: channel("opacity") };
}

export function createCharacterPlayer(onFinish: () => void) {
  const clock = createAnimatedValue(0);
  const pose = signal<ActorPose>(actorAtRest);
  let tracks: Record<MotionPart, Track> | undefined;
  let current: { duration: number; repeat: boolean; notify: boolean } | undefined;
  let paused = false;
  let suspended = false;
  let rate = 1;
  let revision = 0;

  function run(position: number, ticket: number) {
    const clip = current;
    if (!clip || paused || suspended || ticket !== revision || reduceMotion()) return;
    const duration = clip.duration / rate;
    if (clip.repeat && position <= 0) {
      void clock.keyframes([0, 1], { duration, easing: "linear", iterations: "infinite" });
    } else if (position < 1) {
      void clock.timing(1, { duration: duration * (1 - position), easing: "linear" }).then(({ finished }) => {
        if (!finished || ticket !== revision) return;
        if (clip.repeat) run(0, ticket);
        else if (clip.notify) onFinish();
      });
    }
  }

  async function play(clip: MotionClip, { repeat = Boolean(clip.loop), fromCurrent = true, notify = true } = {}) {
    const ticket = ++revision;
    const previous = tracks;
    const { value } = await clock.stop();
    if (ticket !== revision) return;
    tracks = Object.fromEntries(partNames.map(part => [part, framesToTrack(clip.tracks[part] ?? neutralMotionFrames(),
      fromCurrent && !repeat && previous ? trackSnapshot(previous[part], value) : undefined)])) as Record<MotionPart, Track>;
    clock.set(0);
    pose.set(reduceMotion() ? actorAtRest : Object.fromEntries(partNames.map(part => [part, trackPose(tracks![part], clock)])) as ActorPose);
    current = { duration: clip.duration, repeat, notify };
    if (reduceMotion()) { if (notify && !repeat) onFinish(); }
    else run(0, ticket);
  }

  function sync() {
    const ticket = ++revision;
    void clock.stop().then(({ value }) => run(value, ticket));
  }

  effect(() => {
    const hidden = lifecycle() === "background";
    if (hidden === suspended) return;
    suspended = hidden;
    sync();
  });
  cleanup(() => { revision++; void clock.stop(); });
  return { pose, play, pause(value: boolean) { if (paused !== value) { paused = value; sync(); } },
    rate(value: number) { if (rate !== value) { rate = value; sync(); } } };
}

export function CharacterArt(props: { id: CharacterId; size: number; label?: string; pose?: ActorPose }) {
  return <Canvas role={props.label ? "image" : undefined} accessibilityLabel={props.label} accessibilityElementsHidden={!props.label}
    style={{ width: props.size, height: props.size, flexShrink: 0 }} draw={(ctx, size) => {
      const data = characterArtwork(props.id);
      if (!data) return;
      fit(ctx, data, size.width, size.height);
      if (props.pose) actor(ctx, data, props.pose, 1);
      else for (const node of data.nodes) paintVector(ctx, node, 1);
    }} />;
}

export type HatchPhase = "incubating" | "ready" | "stopped";
const incubation = subagentHatchClips(false);
const reveal = subagentHatchClips(true);
const eggOrigins: Record<string, [number, number]> = { egg: [128, 238], eyes: [128, 150], lid: [128, 118], "shell-left": [80, 194], "shell-right": [177, 194] };

function eggPart(ctx: Context, node: VectorNode, poses: Readonly<Record<string, Pose>>, alpha: CanvasNumber, fill = "none") {
  const part = node.attributes["data-hatch-part"] ?? "";
  const pose = poses[part];
  if (node.kind !== "g") { paintVector(ctx, node, alpha, fill); return; }
  ctx.save();
  if (pose) transform(ctx, ...(eggOrigins[part] ?? [128, 128]), pose);
  const opacity = pose ? multiply(alpha, pose.opacity) : alpha;
  for (const child of node.children) eggPart(ctx, child, poses, opacity, node.attributes.fill ?? fill);
  ctx.restore();
}

export function SubagentHatch(props: { id: CharacterId; size: number; phase: HatchPhase; active?: boolean }) {
  const progress = createAnimatedValue(0);
  const partPoses = signal<Readonly<Record<string, Pose>>>({});
  const shell = signal(false);
  let prior: HatchPhase | undefined;
  let revision = 0;
  effect(() => {
    const ticket = ++revision;
    const phase = props.phase;
    const visible = props.active !== false && lifecycle() !== "background" && !reduceMotion();
    const revealing = prior === "incubating" && phase === "ready";
    prior = phase;
    progress.set(0);
    if (phase !== "incubating" && (!revealing || !visible)) {
      shell.set(false);
      partPoses.set({});
      return;
    }
    shell.set(true);
    const clip = revealing ? reveal : incubation;
    partPoses.set(Object.fromEntries(Object.entries(clip.tracks).map(([part, frames]) => [part, trackPose(framesToTrack(frames, undefined, 256), progress)])));
    if (!visible) return;
    if (revealing) {
      void progress.timing(1, { duration: clip.duration, easing: "linear" }).then(() => {
        if (ticket === revision) { shell.set(false); partPoses.set({}); }
      });
    } else void progress.keyframes([0, 1], { duration: clip.duration, easing: "linear", iterations: "infinite" });
  });
  cleanup(() => { revision++; void progress.stop(); });
  return <Canvas accessibilityElementsHidden style={{ width: props.size, height: props.size, flexShrink: 0 }} draw={(ctx, size) => {
    const data = characterArtwork(props.id);
    if (!data) return;
    const poses = partPoses();
    ctx.save();
    fit(ctx, data, size.width, size.height);
    if (poses.avatar) {
      transform(ctx, 128, 128, poses.avatar);
      actor(ctx, data, actorAtRest, poses.avatar.opacity);
    } else if (!shell()) for (const node of data.nodes) paintVector(ctx, node, 1);
    ctx.restore();
    if (shell()) {
      fit(ctx, eggArtwork, size.width, size.height);
      for (const node of eggArtwork.nodes) eggPart(ctx, node, poses, poses.shell?.opacity ?? 1);
    }
  }} />;
}

export function OutlineMark(props: { size: number; ink: string; active?: boolean; variant?: "counter-rotate" | "construction" }) {
  if (props.variant) return <AnimatedContourMark size={props.size} ink={props.ink} active={props.active} variant={props.variant} />;
  const scale = createAnimatedValue(1);
  effect(() => {
    scale.set(1);
    if (props.active && !reduceMotion() && lifecycle() !== "background") {
      void scale.keyframes([0.99, 1, 0.99], { duration: 3200, easing: "easeInOut", iterations: "infinite" });
    }
  });
  cleanup(() => { void scale.stop(); });
  return <Canvas accessibilityElementsHidden style={{ width: props.size, height: props.size, flexShrink: 0,
    transform: [{ scale }] }} draw={(ctx, size) => {
    fit(ctx, logoArtwork, size.width, size.height);
    for (const node of logoArtwork.nodes) paintVector(ctx, node, 1, "none", props.ink);
  }} />;
}

const canonicalPaths = (node: VectorNode): string[] => node.kind === "path" && node.attributes.d ? [node.attributes.d]
  : node.children.flatMap(canonicalPaths);
const markPaths = logoArtwork.nodes.flatMap(canonicalPaths);

const smallMarkContours = [0, 7, 14] as const;
const mediumMarkContours = [0, 3, 7, 11, 14] as const;

/** Stroke weights of the native brand mark, including simplified small sizes. */
export function OpenBitFunLogoMark(props: { size?: number; color: string; accessibilityLabel?: string }) {
  const size = () => props.size ?? 56;
  return <Canvas accessibilityLabel={props.accessibilityLabel ?? "OpenBitFun"}
    style={{ width: size(), height: size(), flexShrink: 0, pointerEvents: "none" }}
    draw={(ctx, bounds) => {
      const dimension = Math.min(bounds.width, bounds.height);
      if (dimension <= 0) return;
      const scale = dimension / 120;
      ctx.save();
      ctx.scale(scale, scale);
      ctx.strokeStyle = props.color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const indices = dimension <= 24 ? smallMarkContours : dimension < 40 ? mediumMarkContours : undefined;
      if (indices) {
        for (const index of indices) {
          const edge = index === markPaths.length - 1;
          const outer = index === 0;
          const stroke = dimension <= 24 ? edge ? 1.15 : outer ? 0.85 : 0.62 : edge ? 1.05 : outer ? 0.7 : 0.52;
          ctx.lineWidth = Math.max(edge ? 1 : 0.5, stroke / scale);
          ctx.globalAlpha = outer ? 0.84 : edge ? dimension <= 24 ? 0.96 : 0.94 : dimension <= 24 ? 0.65 : 0.68;
          ctx.stroke(cachedPath(markPaths[index]!));
        }
      } else {
        for (const [index, path] of markPaths.entries()) {
          ctx.lineWidth = index === markPaths.length - 1 ? 1 : 0.5;
          ctx.globalAlpha = (index === 0 ? 0.9 : index === markPaths.length - 1 ? 1 : 0.75) * 0.85;
          ctx.stroke(cachedPath(path));
        }
      }
      ctx.restore();
    }} />;
}


function AnimatedContourMark(props: { size: number; ink: string; active?: boolean; variant: "counter-rotate" | "construction" }) {
  const clock = createAnimatedValue(0);
  const angle = clock.interpolate({ inputRange: [0, 0.42, 1], outputRange: [0, Math.PI / 3, Math.PI / 3], easing: "easeInOut" });
  const reveal = clock.interpolate({ inputRange: [0, 0.328, 0.625, 0.953, 1], outputRange: [1, 0, 0, -1, 1] });
  const solid = clock.interpolate({ inputRange: [0, 0.328, 0.4375, 0.516, 0.625, 1], outputRange: [0, 0, 1, 1, 0, 0] });
  const trace = clock.interpolate({ inputRange: [0, 0.025, 0.328, 0.4375, 0.516, 0.625, 0.929, 0.953, 1], outputRange: [0, 1, 1, 0, 0, 1, 1, 0, 0] });
  effect(() => {
    clock.set(0);
    if (props.active && !reduceMotion() && lifecycle() !== "background") void clock.keyframes([0, 1], {
      duration: props.variant === "construction" ? 3200 : 1000, iterations: "infinite", easing: "linear",
    });
  });
  cleanup(() => { void clock.stop(); });
  return <Canvas accessibilityElementsHidden style={{ width: props.size, height: props.size, flexShrink: 0 }} draw={(ctx, size) => {
    fit(ctx, logoArtwork, size.width, size.height);
    const inner = markPaths[0];
    const outer = markPaths.at(-1);
    if (!inner || !outer) return;
    ctx.fillStyle = props.ink;
    ctx.strokeStyle = props.ink;
    if (props.variant === "counter-rotate") {
      for (const [index, path] of [outer, inner].entries()) {
        ctx.save();
        ctx.translate(60, 60);
        ctx.rotate(angle.mul(index === 0 ? 1 : -1));
        ctx.translate(-60, -60);
        ctx.lineWidth = 6;
        ctx.stroke(new Path2D(path));
        ctx.restore();
      }
    } else {
      ctx.globalAlpha = props.active ? solid : 1;
      ctx.fill(new Path2D(outer + " " + inner), "evenodd");
      ctx.globalAlpha = props.active ? trace : 0;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      for (const [index, raw] of [outer, inner].entries()) {
        const length = index === 0 ? 342 : 202;
        ctx.setLineDash([length, length]);
        ctx.lineDashOffset = reveal.mul(index === 0 ? length : -length);
        ctx.stroke(new Path2D(raw));
      }
    }
  }} />;
}
