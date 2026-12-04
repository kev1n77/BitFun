//! Windows locks the running bundle. A detached helper waits for clean exit,
//! publishes the already verified bundle, and relaunches as the same user.
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use openbitfun_services_core::process_manager::create_detached_command;

use super::{
    portable::{self, Format},
    PortableHandoff,
};

pub(super) fn handoff(
    archive: &Path,
    version: &str,
    receipt: &Path,
) -> io::Result<PortableHandoff> {
    use base64::Engine;
    let (stage, lock, target, _) = portable::stage(archive, Format::Zip, version)?;
    let ready = stage.path().join("ready");
    let system_root = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("Windows system directory is unavailable"))?;
    let powershell = system_root.join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let script: Vec<u8> = include_str!("windows_update.ps1")
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(script);
    let arguments = std::env::args_os()
        .skip(1)
        .map(|argument| quote_argument(&argument.to_string_lossy()))
        .collect::<Vec<_>>()
        .join(" ");
    let mut child = create_detached_command(powershell)
        .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded])
        .current_dir(
            &target
                .parent()
                .ok_or_else(|| io::Error::other("Missing install parent"))?,
        )
        .env("OBF_UPDATE_PARENT", std::process::id().to_string())
        .env("OBF_UPDATE_STAGE", stage.path())
        .env("OBF_UPDATE_TARGET", &target)
        .env("OBF_UPDATE_RECEIPT", receipt)
        .env("OBF_UPDATE_VERSION", version)
        .env("OBF_UPDATE_CURRENT", crate::VERSION)
        .env("OBF_UPDATE_ARGUMENTS", arguments)
        .spawn()?;
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if ready.is_file() {
            return Ok(PortableHandoff {
                child,
                stage: stage.keep(),
                _lock: lock,
            });
        }
        if child.try_wait()?.is_some() || Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::other(
                "The Windows update helper could not start",
            ));
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

fn quote_argument(argument: &str) -> String {
    let mut quoted = String::from("\"");
    let mut slashes = 0;
    for character in argument.chars() {
        if character == '\\' {
            slashes += 1;
            continue;
        }
        if character == '"' {
            quoted.extend(std::iter::repeat_n('\\', slashes + 1));
        }
        quoted.extend(std::iter::repeat_n('\\', slashes));
        quoted.push(character);
        slashes = 0;
    }
    quoted.extend(std::iter::repeat_n('\\', slashes * 2));
    quoted.push('"');
    quoted
}
