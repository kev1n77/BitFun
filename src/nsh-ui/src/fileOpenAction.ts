// Backend-driven routing for clicking file links in Sessions and launching
// local files in the operating system's default application.
//
// All format classification, size thresholds, preference rules, safety caps,
// and locality policy live in Rust (`openbitfun_product_domains::file_open_policy`),
// served by `resolve_file_open_action`. This module only reports client runtime
// capabilities (`clientLocality`, `clientSupportsPdfPreview`), forwards the
// user's stored `app.flow_chat.file_link_open_behavior` preference, and runs
// the returned UI or external-open action without duplicating policy rules.

import { getConfig } from "./api";
import { invokeCommand } from "./bridge";
import { pdfPreviewSupported } from "./fileStore";
import { fleetDeviceById } from "./fleetStore";
import { basename } from "./format";
import { isCommandUnavailable } from "./hostCommands";
import { localizeHostError, tr } from "./i18n";
import { isDesktopLocalShell, isDeviceOnThisMachine } from "./shared/deviceScope";
import { errorMessageOf } from "./shared/errorUtils";
import { openInAuxPane } from "./state";
import { pushToast } from "./ui/overlays";

export const FILE_LINK_OPEN_BEHAVIOR_CONFIG_PATH = "app.flow_chat.file_link_open_behavior";

export type FileOpenBehaviorPreference = "auto" | "inline_preview" | "external_app";

export type FileOpenClientLocality = "local_desktop" | "remote_device" | "no_local_shell";

export type FileOpenAction = "inline_preview" | "open_external" | "unsupported";

export type FileOpenCategory =
  | "markdown"
  | "text_or_code"
  | "image"
  | "office_document"
  | "pdf"
  | "archive"
  | "media"
  | "binary"
  | "directory"
  | "unknown";

export type FileOpenReason =
  | "inline_supported"
  | "format_prefers_external"
  | "exceeds_inline_size_limit"
  | "exceeds_inline_safety_limit"
  | "format_not_previewable_inline"
  | "inline_preview_unavailable"
  | "user_prefers_external"
  | "directory_opens_externally"
  | "remote_workspace_external_unavailable"
  | "remote_device_external_unavailable"
  | "client_no_local_shell"
  | "host_no_desktop_shell";

export interface FileOpenDecision {
  action: FileOpenAction;
  category: FileOpenCategory;
  reason: FileOpenReason;
  sizeBytes?: number;
  inlineLimitBytes?: number;
  isRemoteWorkspace?: boolean;
  canDownload?: boolean;
}

export interface OpenFileInExternalAppResponse {
  outcome: "opened_external" | "revealed_in_file_manager";
  method?: string;
  fallbackReason?: string;
}

export interface OpenFileExternallyOptions {
  path: string;
  workspaceId?: string | null;
  deviceId?: string | null;
  isRemoteWorkspace?: boolean;
  /** Optional decision reason so safety-limit or missing-viewer fallbacks surface an explicit notice. */
  reason?: FileOpenReason;
}

export interface OpenSessionFileLinkOptions extends OpenFileExternallyOptions {
  pane?: 0 | 1;
}

export function clientLocalityForDevice(deviceId?: string | null): FileOpenClientLocality {
  if (!isDesktopLocalShell()) return "no_local_shell";
  return isDeviceOnThisMachine(deviceId) ? "local_desktop" : "remote_device";
}

function deviceLabelOf(deviceId?: string | null): string {
  const name = fleetDeviceById(deviceId)?.name?.trim();
  return name || tr("files.openExternalUnknownDevice");
}

function displayNameOf(path: string): string {
  return basename(path) || path;
}

function parsePreference(value: unknown): FileOpenBehaviorPreference | undefined {
  if (value === "auto" || value === "inline_preview" || value === "external_app") {
    return value;
  }
  return undefined;
}

async function readStoredFileLinkPreference(
  route?: { target: string },
): Promise<FileOpenBehaviorPreference | undefined> {
  try {
    const value = await getConfig(FILE_LINK_OPEN_BEHAVIOR_CONFIG_PATH, true, route);
    return parsePreference(value);
  } catch {
    return undefined;
  }
}

function pushUnsupportedToast(
  path: string,
  reason: FileOpenReason,
  deviceId?: string | null,
): void {
  const name = displayNameOf(path);
  switch (reason) {
    case "remote_workspace_external_unavailable":
      pushToast(tr("files.openExternalRemoteWorkspace", { name }), "warning");
      return;
    case "remote_device_external_unavailable":
      pushToast(
        tr("files.openExternalRemoteDevice", { name, device: deviceLabelOf(deviceId) }),
        "warning",
      );
      return;
    case "host_no_desktop_shell":
      pushToast(
        tr("files.openExternalCliPeer", { name, device: deviceLabelOf(deviceId) }),
        "warning",
      );
      return;
    default:
      pushToast(tr("files.openExternalNoLocalShell", { name }), "warning");
  }
}

/**
 * Opens a workspace or local file using the operating system's default
 * application. Explicitly rejects remote workspaces, fleet peers, and
 * non-desktop clients without local fallback; degrades visibly if default-app
 * launch fails.
 */
export async function openFileExternally(options: OpenFileExternallyOptions): Promise<boolean> {
  const name = displayNameOf(options.path);
  if (options.isRemoteWorkspace) {
    pushToast(tr("files.openExternalRemoteWorkspace", { name }), "warning");
    return false;
  }
  const locality = clientLocalityForDevice(options.deviceId);
  if (locality === "no_local_shell") {
    pushToast(tr("files.openExternalNoLocalShell", { name }), "warning");
    return false;
  }
  if (locality === "remote_device") {
    pushToast(
      tr("files.openExternalRemoteDevice", { name, device: deviceLabelOf(options.deviceId) }),
      "warning",
    );
    return false;
  }

  const route = options.deviceId ? { target: options.deviceId } : undefined;
  const payload = {
    path: options.path,
    ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
  };

  try {
    const reply = await invokeCommand<OpenFileInExternalAppResponse | null>(
      "open_file_in_external_app",
      payload,
      route,
    );
    if (reply?.outcome === "revealed_in_file_manager") {
      pushToast(tr("files.openExternalRevealedFallback", { name }), "warning");
      return true;
    }
    if (options.reason === "exceeds_inline_safety_limit") {
      pushToast(tr("files.openExternalSafetyLimitFallback", { name }), "warning");
    } else if (options.reason === "inline_preview_unavailable") {
      pushToast(tr("files.openExternalPreviewUnavailableFallback", { name }), "info");
    } else {
      pushToast(tr("files.openedInExternalApp", { name }), "info");
    }
    return true;
  } catch (error) {
    if (isCommandUnavailable(error, "open_file_in_external_app")) {
      // Older 2.0 desktop backend without `open_file_in_external_app`: try
      // revealing in the OS file manager and surface an explicit notice.
      try {
        await invokeCommand<unknown>("reveal_in_explorer", payload, route);
        pushToast(tr("files.openExternalRevealedFallback", { name }), "warning");
        return true;
      } catch (revealError) {
        pushToast(
          tr("files.openExternalFailed", {
            name,
            error: localizeHostError(errorMessageOf(revealError)),
          }),
          "error",
        );
        return false;
      }
    }
    pushToast(
      tr("files.openExternalFailed", {
        name,
        error: localizeHostError(errorMessageOf(error)),
      }),
      "error",
    );
    return false;
  }
}

/**
 * Handles a clicked file link/path from Sessions (message replies, tool cards,
 * plan cards) by reporting client capabilities & preference to the
 * workspace-owning backend and executing its authoritative open decision
 * (`inline_preview` vs. `open_external` vs. `unsupported`).
 */
export async function openSessionFileLink(options: OpenSessionFileLinkOptions): Promise<void> {
  const locality = clientLocalityForDevice(options.deviceId);
  const route = options.deviceId ? { target: options.deviceId } : undefined;
  const preference = await readStoredFileLinkPreference(route);
  const payload = {
    path: options.path,
    ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
    clientLocality: locality,
    clientSupportsPdfPreview: pdfPreviewSupported(),
    ...(preference ? { preference } : {}),
  };

  let decision: FileOpenDecision;
  try {
    const reply = await invokeCommand<FileOpenDecision | null>(
      "resolve_file_open_action",
      payload,
      route,
    );
    if (!reply || !reply.action) {
      throw new Error("Empty file-open decision from host");
    }
    decision = reply;
  } catch (error) {
    if (isCommandUnavailable(error, "resolve_file_open_action")) {
      // Older 2.0 backend without `resolve_file_open_action`: fall back to the
      // existing Files pane path (which still checks file size before reading).
      openInAuxPane("files", options.path, options.pane);
      return;
    }
    pushToast(
      tr("files.openLinkFailed", {
        name: displayNameOf(options.path),
        error: localizeHostError(errorMessageOf(error)),
      }),
      "error",
    );
    return;
  }

  if (decision.action === "inline_preview") {
    openInAuxPane("files", options.path, options.pane);
    return;
  }

  if (decision.action === "open_external") {
    await openFileExternally({
      path: options.path,
      workspaceId: options.workspaceId,
      deviceId: options.deviceId,
      isRemoteWorkspace: decision.isRemoteWorkspace ?? options.isRemoteWorkspace,
      reason: decision.reason,
    });
    return;
  }

  pushUnsupportedToast(options.path, decision.reason, options.deviceId);
}
