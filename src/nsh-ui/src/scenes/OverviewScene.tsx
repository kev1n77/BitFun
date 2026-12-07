import { context, effect, Scroll, signal, Text, View, type JSX } from "nsh";
import { Button as NativeButton } from "nsh/base";
import { token, UiTheme } from "../../../../design-system/packages/nsh-ui/src/appearance";
import { CharacterArt } from "../../../../design-system/packages/nsh-ui/src/brandArtwork";
import { Card } from "../../../../design-system/packages/nsh-ui/src/content";
import { cardFrameStyle } from "../../../../design-system/packages/nsh-ui/src/surfaces";
import { openCreateBotBuilder } from "../agentsCatalogStore";
import { openNewAssistantModal } from "../assistantStore";
import { formatCount, formatTokens } from "../format";
import { homeUsageActivity, loadAccountActivity, overviewLoading, overviewResourceCounts,
  overviewUsageMetrics, usageActivityNote, usageSummary } from "../homeStore";
import { tr } from "../i18n";
import { skillsTab } from "../skillsCatalogStore";
import { deviceContext, navigateScene } from "../state";
import { componentAppearance, layout, palette, space, textSize, textStyle } from "../theme";
import { FloatingNotice } from "../ui/overlays";
import { Button } from "../ui/primitives";
import { CaptionDragStrip } from "../ui/titleBar";
import { UsageCalendar } from "../ui/UsageCalendar";

function OverviewSection(props: { title: string; actions?: JSX.Element; children: JSX.Element }) {
  return <View style={{ gap: space.xl, minWidth: 0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: space.sm }}>
      <Text role="header" style={textStyle("sectionTitle")}>{props.title}</Text>
      {props.actions}
    </View>
    {props.children}
  </View>;
}

const OverviewResourcesHovered = context<() => boolean>(() => false);

function OverviewResources(props: { testID?: string; children: JSX.Element }) {
  const hovered = signal(false);
  return <OverviewResourcesHovered.Provider value={hovered}>
    <View testID={props.testID} onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)}
      style={{ ...cardFrameStyle({ surface: "subtle", border: "none", radius: layout.canvasRadius }),
        flexDirection: "row", flexWrap: "wrap", minWidth: 0, overflow: "hidden" }}>
      {props.children}
    </View>
  </OverviewResourcesHovered.Provider>;
}

function OverviewResource(props: {
  testID: string; label: string; description: string; count?: number | null; divider?: boolean; onPress: () => void;
}) {
  const count = () => props.count == null ? "" : formatCount(props.count) || "0";
  const dividerAbove = signal(false);
  const groupHovered = OverviewResourcesHovered();
  return <NativeButton accessibilityLabel={props.label} testID={props.testID} onPress={props.onPress}
    onLayout={props.divider ? event => dividerAbove.set(event.bounds.origin.y > 0) : undefined}
    focusVisibleStyle={{ backgroundColor: token("color.selection.surface") }}
    hoverStyle={{ backgroundColor: token("color.action.neutral.surface") }}
    activeStyle={{ backgroundColor: token("color.action.neutral.surfacePressed") }}
    style={{ position: "relative", flexBasis: 148, flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 112, padding: space.lg,
      alignItems: "stretch", cursor: "pointer", userSelect: "none" }}>
    <View style={{ minWidth: 0, gap: space.sm, pointerEvents: "none" }}>
      <Text style={{ ...textStyle("label"), fontWeight: "600" }}>{props.label}</Text>
      <If when={count()}>{value => <Text style={textStyle("pageTitle", { tabular: true })}>{value()}</Text>}</If>
      <Text style={textStyle("caption")}>{props.description}</Text>
    </View>
    <If when={props.divider}>
      <View accessibilityElementsHidden style={{ position: "absolute", top: 0, left: 0,
        right: dividerAbove() ? 0 : undefined, bottom: dividerAbove() ? undefined : 0,
        alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
        <View testID={`${props.testID}-divider`} style={{ width: dividerAbove() ? space.x6l : 1,
          height: dividerAbove() ? 1 : space.x6l, backgroundColor: palette().borderSubtle,
          opacity: groupHovered() ? 0 : 1, pointerEvents: "none" }} />
      </View>
    </If>
  </NativeButton>;
}

function OverviewUsage() {
  const usage = () => usageSummary();
  const metrics = () => overviewUsageMetrics();
  const days = (count: number) => tr("overview.days", { count: formatCount(count) || "0" });
  const items = () => [
    { label: tr("overview.totalTokens"), value: usage() ? formatTokens(usage()!.totalTokens) || "0" : "—" },
    { label: tr("overview.peakTokens"), value: homeUsageActivity() ? formatTokens(metrics().peakTokens) || "0" : "—" },
    { label: tr("overview.longestTask"), value: "—" },
    { label: tr("overview.longestStreak"), value: homeUsageActivity() ? days(metrics().longestStreak) : "—" },
    { label: tr("overview.currentStreak"), value: homeUsageActivity() ? days(metrics().currentStreak) : "—" },
  ];
  return <View role="group" accessibilityLabel={tr("overview.usage")} style={{
    flexDirection: "row", flexWrap: "wrap", minHeight: 88, borderRadius: layout.canvasRadius, borderWidth: 1,
    borderColor: palette().borderSubtle, alignItems: "center", paddingVertical: space.lg,
  }}>
    <Each of={items()} key={item => item.label}>{(item, index) =>
      <View style={{ minWidth: 96, flex: 1, alignItems: "center", paddingHorizontal: space.sm, gap: space.sm,
        borderLeftWidth: index() === 0 ? 0 : 1, borderColor: palette().borderSubtle }}>
        <Text style={textStyle("body", { tabular: true })}>{overviewLoading() ? "…" : item().value}</Text>
        <Text style={{ ...textStyle("caption"), textAlign: "center", numberOfLines: 2 }}>{item().label}</Text>
      </View>
    }</Each>
  </View>;
}

/** Desktop Home assembles its entry points and the selected runtime's overview. */
export function OverviewScene() {
  effect(() => {
    const target = deviceContext() || undefined;
    void loadAccountActivity(true, target);
  });
  const openSkills = (tab: "installed" | "marketplace") => navigateScene("skills", () => skillsTab.set(tab));

  return <UiTheme.Provider value={componentAppearance()}>
    <View testID="personal-overview" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <CaptionDragStrip />
      <Scroll smoothWheel style={{ flex: 1, minHeight: 0 }}>
        <View testID="overview-content" style={{ width: "100%", maxWidth: (layout.conversationWidth + space.x3l * 2) * 3 / 4,
          alignSelf: "center", paddingHorizontal: space.x3l, paddingBottom: space.x3l, gap: space.x5l }}>
          <View style={{ minHeight: 212, alignItems: "center", justifyContent: "center", gap: space.lg, paddingTop: space.md }}>
            <CharacterArt id="robot-04" size={136} />
            <Text role="header" style={{ ...textStyle("pageTitle"), fontSize: textSize(20), textAlign: "center" }}>{tr("overview.greeting")}</Text>
          </View>
          <OverviewUsage />
          <OverviewSection title={tr("nav.agents")} actions={<View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <Button label={tr("agents.newAgent")} leadingIcon="plus" size="sm" variant="ghost"
              onPress={() => navigateScene("agents", () => openCreateBotBuilder("mode"))} />
            <Button label={tr("assistants.newAssistant")} leadingIcon="plus" size="sm" variant="ghost"
              onPress={() => navigateScene("assistants", openNewAssistantModal)} />
          </View>}>
            <OverviewResources testID="overview-agent-resources">
              <OverviewResource testID="overview-agents" label={tr("nav.agents")} description={tr("overview.agents")}
                onPress={() => navigateScene("agents")} />
              <OverviewResource divider testID="overview-assistants" label={tr("nav.assistants")} description={tr("overview.assistants")}
                count={overviewResourceCounts()?.assistants} onPress={() => navigateScene("assistants")} />
            </OverviewResources>
          </OverviewSection>
          <OverviewSection title={tr("overview.apps")}>
            <OverviewResources>
              <OverviewResource testID="overview-apps" label={tr("overview.apps")} description={overviewResourceCounts()?.runningSpaces == null
                ? tr("overview.manageApps") : tr("overview.runningApps", { count: formatCount(overviewResourceCounts()!.runningSpaces!) || "0" })}
                count={overviewResourceCounts()?.spaces} onPress={() => navigateScene("spaces")} />
            </OverviewResources>
          </OverviewSection>
          <OverviewSection title={tr("nav.skills")}>
            <OverviewResources>
              <OverviewResource testID="overview-installed-skills" label={tr("overview.installedSkills")} description={tr("overview.manageSkills")}
                count={overviewResourceCounts()?.skills} onPress={() => openSkills("installed")} />
              <OverviewResource divider testID="overview-discover-skills" label={tr("overview.discoverSkills")} description={tr("overview.browseSkills")}
                onPress={() => openSkills("marketplace")} />
            </OverviewResources>
          </OverviewSection>
          <OverviewSection title={tr("overview.activity")} actions={
            <Button label={tr("settings.page.activity")} size="sm" variant="ghost"
              onPress={() => navigateScene("settings", () => void import("./SettingsScene").then(mod => mod.requestSettingsPage("activity")))} />
          }>
            <If when={homeUsageActivity()} else={
              <If when={usageActivityNote()}>{note => <FloatingNotice tone="warning" message={note()} />}</If>
            }>
              {activity => <Card testID="overview-activity" appearance="plain" padding={space.lg}>
                <UsageCalendar activity={activity()} label="overview-activity-heatmap" />
              </Card>}
            </If>
          </OverviewSection>
        </View>
      </Scroll>
    </View>
  </UiTheme.Provider>;
}
