import { View, type JSX, type StyleProp, type ViewStyle } from "nsh";
import { Input, type InputProps } from "nsh/base";
import { space, textRecipe, sizeToken, token } from "./appearance";
import { useFieldSurface } from "./formLayout";

/** Editor or input hosted inside a composed control surface. */
export function FieldInput(props: InputProps) {
  return <Input {...props} style={[textRecipe("type.label.md"), {
    minWidth: 0, color: token("color.content.primary"), placeholderColor: token("color.field.placeholder"),
    caretColor: token("color.accent.default"),
  }, props.style]} />;
}

export function FieldSurface(props: {
  appearance?: "field" | "soft" | "embedded" | "panel";
  shape?: "field" | "pill";
  disabled?: boolean;
  invalid?: boolean;
  focusShadow?: string;
  children?: JSX.Element;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const kind = () => props.appearance ?? "field";
  const embedded = () => kind() === "embedded";
  const panel = () => kind() === "panel";
  const ambient = () => kind() === "field" && useFieldSurface() === "ambient";
  const interactive = () => !props.disabled && !embedded();
  const border = (state: "border" | "borderHover" | "borderActive") =>
    token(props.invalid ? "color.status.danger.border" : `color.field.${state}`);
  const background = () => embedded() || ambient() ? "transparent" : token(panel() ? "color.surface.raised"
    : kind() === "soft" ? "color.surface.subtle" : "color.field.background");
  return <View testID={props.testID} style={[{
    boxSizing: "border-box", minWidth: 0, flexDirection: panel() ? "column" : "row",
    alignItems: panel() ? "stretch" : "center", gap: panel() ? 0 : space(2),
    paddingHorizontal: embedded() || panel() ? 0 : space(2),
    borderWidth: embedded() ? 0 : sizeToken("border.width.default"), borderColor: border("border"),
    borderRadius: embedded() ? 0 : sizeToken(panel() ? "radius.lg" : props.shape === "pill" ? "radius.pill" : "radius.base"),
    borderCurve: "continuous", backgroundColor: background(), boxShadow: panel() ? token("shadow.menu") : undefined,
  }, props.style]}
    hoverStyle={interactive() ? {
      borderColor: border("borderHover"), backgroundColor: kind() === "field" && !ambient() ? token("color.field.backgroundHover") : background(),
    } : undefined}
    focusWithinStyle={interactive() ? { borderColor: border("borderActive"), boxShadow: props.focusShadow } : undefined}>
    {props.children}
  </View>;
}
