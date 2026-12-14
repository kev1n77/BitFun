// Session Markdown and file chips share the same path resolution and local
// actions. A normal click always goes through the workspace's open policy.
import { openUrl, type ContextMenuEvent } from "nsh";
import type { TextViewContextMenuSelectEvent, TextViewMenuItem } from "nsh/base";
import { isAvailable as desktopMenusAvailable, Menu } from "nsh/desktop";
import type { WorkspaceKey } from "../fleetTypes";
import {
  canUseLocalFileActions, openFileExternally, openSessionFileLink, revealFileInManager,
  type OpenSessionFileLinkOptions,
} from "../fileOpenAction";
import { currentLocale, localizeHostError, tr, type AppLocale } from "../i18n";
import { resolveWorkspaceFilePath } from "../shared/workspaceUtils";
import { resolveOpenBitFunFileUri, resolveWorkspaceMarkdownLink } from "./markdown";
import { copyTextToClipboard, pushToast } from "./overlays";

export interface SessionLinkContext extends WorkspaceKey {
  sessionId?: string | null;
  root: string;
  isRemoteWorkspace: boolean;
  pane: 0 | 1;
}

// linkSchemes is a desktop-only TextView extension in the pinned NSH patch.
// An empty scheme includes relative paths and Windows drive letters.
type LinkMenuItem = TextViewMenuItem & { linkSchemes?: string[] };
const fileSchemes = ["", "file", "computer", "openbitfun"];

// Keep the native TextView prop stable while replies stream. No paths or
// workspace identifiers live in the menu. Selection resolves the clicked URL.
type MenuKind = "links" | "paths" | "local";
const menus = new Map<MenuKind, { locale: AppLocale; items: LinkMenuItem[] }>();

export function sessionLinkMenu(context: SessionLinkContext | null): LinkMenuItem[] {
  const kind = !desktopMenusAvailable || !context ? "links" : canUseLocalFileActions(context) ? "local" : "paths";
  const locale = currentLocale();
  const cached = menus.get(kind);
  if (cached?.locale === locale) return cached.items;
  const items: LinkMenuItem[] = [{ id: "openLink", label: tr("files.openLink") }];
  if (kind === "local") {
    items.push(
      { id: "revealFile", label: tr("files.revealInFinder"), linkSchemes: fileSchemes },
      { id: "openExternal", label: tr("files.openInDefaultApp"), linkSchemes: fileSchemes },
    );
  }
  if (kind !== "links") items.push({ id: "copyPath", label: tr("files.copyPath"), linkSchemes: fileSchemes });
  items.push({ id: "copyLink", label: tr("files.copyLink") });
  menus.set(kind, { locale, items });
  return items;
}

async function copyPath(path: string): Promise<void> {
  if (await copyTextToClipboard(path)) pushToast(tr("files.copied"), "success");
}

export function handleSessionLink(
  event: { url: string } | TextViewContextMenuSelectEvent,
  context: SessionLinkContext | null,
): void {
  // The native "openLink" selection already sends onLinkPress. Handling both
  // events would open the target twice.
  const action = "id" in event ? event.id : "press";
  if (!event.url || action === "openLink" || action === "copyLink") return;
  const link = resolveWorkspaceMarkdownLink(event.url, context?.root, context?.isRemoteWorkspace, context ?? undefined);
  if (link.kind === "external" && action === "press") {
    void openUrl(link.url).catch(error => pushToast(localizeHostError(error), "error"));
    return;
  }
  if (link.kind !== "workspace") return;
  if (!context) {
    pushToast(tr("chat.historyActionNotReady"), "warning");
    return;
  }
  const target = { ...context, path: link.path, line: link.line };
  switch (action) {
    case "press": void openSessionFileLink(target); break;
    case "revealFile": void revealFileInManager(target); break;
    case "openExternal": void openFileExternally(target); break;
    case "copyPath": void copyPath(target.path); break;
  }
}

/** Tool operands and chips are literal paths. Only runtime URIs need rewriting. */
export function sessionFileTarget(context: SessionLinkContext | null, path: string, base?: string): OpenSessionFileLinkOptions | null {
  if (!context || !path) return null;
  const { root, isRemoteWorkspace } = context;
  const directory = base ? resolveWorkspaceFilePath(base, root, isRemoteWorkspace) : root;
  const resolved = /^openbitfun:\/\//i.test(path.trim())
    ? resolveOpenBitFunFileUri(path, context)
    : { path: resolveWorkspaceFilePath(path, directory, isRemoteWorkspace) };
  return resolved?.path ? { ...context, ...resolved } : null;
}

export function showSessionFileMenu(event: ContextMenuEvent, target: OpenSessionFileLinkOptions | null): void {
  if (!desktopMenusAvailable || !target) return;
  const local = canUseLocalFileActions(target);
  void Menu.popup([
    local && { label: tr("files.revealInFinder"), onSelect: () => void revealFileInManager(target) },
    local && { label: tr("files.openInDefaultApp"), onSelect: () => void openFileExternally(target) },
    { label: tr("files.copyPath"), onSelect: () => void copyPath(target.path) },
  ], event.pagePosition);
}
