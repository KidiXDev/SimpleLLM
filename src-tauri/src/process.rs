use std::{
    collections::HashMap, ffi::OsStr, path::Path, pin::pin, process::Stdio, sync::Mutex,
    time::Duration,
};

use serde::Serialize;
use tauri::{State, ipc::Channel};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    process::Command,
};

const MAX_STREAM_BYTES: usize = 1024 * 1024;
const DRAIN_GRACE: Duration = Duration::from_secs(1);

#[derive(Default)]
pub struct Procs(Mutex<HashMap<String, u32>>);

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Exit {
    code: Option<i32>,
    timed_out: bool,
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A command whose whole process tree `kill_tree` can end.
pub fn group(program: impl AsRef<OsStr>) -> std::process::Command {
    let mut c = std::process::Command::new(program);
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut c, 0);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, CREATE_NO_WINDOW);
    c
}

fn shell(command: &str) -> Command {
    #[cfg(unix)]
    let std_cmd = {
        let mut c = group("sh");
        c.arg("-c").arg(command);
        c
    };
    #[cfg(windows)]
    let std_cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = group("cmd");
        c.arg("/C").raw_arg(command);
        c
    };
    let mut cmd = Command::from(std_cmd);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PAGER", "cat")
        .env("GIT_PAGER", "cat")
        .kill_on_drop(true);
    cmd
}

#[cfg(unix)]
pub fn kill_tree(pid: u32) {
    // killpg(0) would signal this app's own process group.
    if pid == 0 {
        return;
    }
    // SAFETY: killpg only sends a signal; group() made the child a group leader with process_group(0).
    unsafe {
        libc::killpg(pid as libc::pid_t, libc::SIGKILL);
    }
}

#[cfg(windows)]
pub fn kill_tree(pid: u32) {
    use std::os::windows::process::CommandExt;
    if pid == 0 {
        return;
    }
    let _ = std::process::Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

async fn pump(stream: Option<impl AsyncRead + Unpin>, emit: impl Fn(String)) {
    let Some(stream) = stream else { return };
    let mut reader = BufReader::new(stream);
    let mut line = Vec::new();
    let mut sent = 0;
    while reader.read_until(b'\n', &mut line).await.unwrap_or(0) > 0 {
        if sent < MAX_STREAM_BYTES {
            sent += line.len();
            emit(String::from_utf8_lossy(&line).into_owned());
        }
        line.clear();
    }
}

pub async fn run(
    dir: &Path,
    command: &str,
    timeout: Duration,
    emit: impl Fn(String) + Clone,
    on_spawn: impl FnOnce(u32),
) -> Result<Exit, String> {
    let mut child = shell(command)
        .current_dir(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    let pid = child.id().unwrap_or(0);
    on_spawn(pid);
    let stdout = pump(child.stdout.take(), emit.clone());
    let stderr = pump(child.stderr.take(), emit);
    let mut output = pin!(async {
        tokio::join!(stdout, stderr);
    });
    let finished = tokio::time::timeout(timeout, async {
        // Read while it runs: a command that fills an unread pipe never ends.
        tokio::select! {
            status = child.wait() => {
                // A background grandchild can hold the pipes open after the shell exits.
                let _ = tokio::time::timeout(DRAIN_GRACE, &mut output).await;
                status
            }
            () = &mut output => child.wait().await,
        }
    })
    .await;
    // Background processes the command left behind would outlive the run.
    kill_tree(pid);
    match finished {
        Ok(status) => Ok(Exit {
            code: status.map_err(|e| e.to_string())?.code(),
            timed_out: false,
        }),
        Err(_) => Ok(Exit {
            code: None,
            timed_out: true,
        }),
    }
}

#[tauri::command]
pub async fn proc_run(
    procs: State<'_, Procs>,
    id: String,
    root: String,
    command: String,
    timeout: u64,
    on_output: Channel<String>,
) -> Result<Exit, String> {
    let dir = Path::new(&root)
        .canonicalize()
        .map_err(|_| "Folder not found".to_string())?;
    let result = run(
        &dir,
        &command,
        Duration::from_secs(timeout.max(1)),
        move |chunk| {
            let _ = on_output.send(chunk);
        },
        |pid| {
            procs.0.lock().unwrap().insert(id.clone(), pid);
        },
    )
    .await;
    procs.0.lock().unwrap().remove(&id);
    result
}

#[tauri::command]
pub fn proc_kill(procs: State<'_, Procs>, id: String) {
    if let Some(pid) = procs.0.lock().unwrap().remove(&id) {
        kill_tree(pid);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    #[cfg(unix)]
    use std::time::Instant;

    use super::*;

    #[cfg(unix)]
    const PRINT_4000_LINES: &str = "i=0; while [ $i -lt 4000 ]; do echo 0123456789012345678901234567890123456789; i=$((i+1)); done";
    #[cfg(windows)]
    const PRINT_4000_LINES: &str =
        "for /L %i in (1,1,4000) do @echo 0123456789012345678901234567890123456789";

    #[tokio::test]
    async fn reads_more_output_than_a_pipe_holds() {
        let lines = Arc::new(Mutex::new(0));
        let count = lines.clone();
        let exit = run(
            &std::env::temp_dir(),
            PRINT_4000_LINES,
            Duration::from_secs(10),
            move |_| *count.lock().unwrap() += 1,
            |_| {},
        )
        .await
        .unwrap();
        assert!(!exit.timed_out);
        assert_eq!(*lines.lock().unwrap(), 4000);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn streams_output_and_reports_exit_code() {
        let lines = Arc::new(Mutex::new(Vec::new()));
        let sink = lines.clone();
        let exit = run(
            Path::new("/tmp"),
            "echo one; echo two >&2; exit 3",
            Duration::from_secs(5),
            move |l| sink.lock().unwrap().push(l),
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(exit.code, Some(3));
        let mut got = lines.lock().unwrap().clone();
        got.sort();
        assert_eq!(got, vec!["one\n", "two\n"]);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn timeout_kills_the_process_tree() {
        let start = Instant::now();
        let exit = run(
            Path::new("/tmp"),
            "sleep 30 & sleep 30",
            Duration::from_millis(300),
            |_| {},
            |_| {},
        )
        .await
        .unwrap();
        assert!(exit.timed_out);
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
