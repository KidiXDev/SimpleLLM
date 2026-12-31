use std::{
    collections::{HashMap, VecDeque},
    ffi::OsString,
    path::Path,
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, ipc::Channel};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, Command},
};

use crate::process::{group, kill_tree};

const MAX_ERROR_LINES: usize = 10;
const ERROR_GRACE: Duration = Duration::from_secs(1);

struct Program {
    pid: u32,
    stdin: Arc<tokio::sync::Mutex<ChildStdin>>,
}

#[derive(Default)]
pub struct Programs(Mutex<HashMap<String, Program>>);

impl Programs {
    pub fn stop_all(&self) {
        for (_, program) in self.0.lock().unwrap().drain() {
            kill_tree(program.pid);
        }
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Event {
    Line(String),
    End(String),
}

/// Windows only looks for .exe files itself, but npx and similar tools are .cmd files.
#[cfg(windows)]
fn locate(command: &str) -> OsString {
    let folders = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&folders)
        .flat_map(|folder| {
            [".exe", ".cmd", ".bat"].map(|extension| folder.join(format!("{command}{extension}")))
        })
        .find(|path| path.is_file())
        .map_or_else(|| command.into(), Into::into)
}

#[cfg(unix)]
fn locate(command: &str) -> OsString {
    command.into()
}

fn spawn(
    dir: &Path,
    command: &str,
    args: &[String],
    env: &HashMap<String, String>,
) -> Result<Child, String> {
    Command::from(group(locate(command)))
        .args(args)
        .envs(env)
        .current_dir(dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Could not start {command}: {e}"))
}

async fn each_line(stream: Option<impl AsyncRead + Unpin>, mut emit: impl FnMut(String)) {
    let Some(stream) = stream else { return };
    let mut reader = BufReader::new(stream);
    let mut line = Vec::new();
    while reader.read_until(b'\n', &mut line).await.unwrap_or(0) > 0 {
        emit(String::from_utf8_lossy(&line).trim_end().to_owned());
        line.clear();
    }
}

async fn last_lines(stream: Option<impl AsyncRead + Unpin>) -> String {
    let mut lines = VecDeque::new();
    each_line(stream, |line| {
        if lines.len() == MAX_ERROR_LINES {
            lines.pop_front();
        }
        lines.push_back(line);
    })
    .await;
    Vec::from(lines).join("\n")
}

/// Reports every line of output, and the last errors once the output has ended.
async fn follow(mut child: Child, emit: impl Fn(Event)) {
    let pid = child.id().unwrap_or(0);
    let errors = tokio::spawn(last_lines(child.stderr.take()));
    each_line(child.stdout.take(), |line| emit(Event::Line(line))).await;
    kill_tree(pid);
    let _ = child.wait().await;
    let errors = tokio::time::timeout(ERROR_GRACE, errors).await;
    let message = errors.ok().and_then(Result::ok).unwrap_or_default();
    emit(Event::End(if message.is_empty() {
        "The program ended".into()
    } else {
        message
    }));
}

#[tauri::command]
pub async fn program_start(
    app: AppHandle,
    id: String,
    command: String,
    args: Vec<String>,
    env: HashMap<String, String>,
    on_event: Channel<Event>,
) -> Result<(), String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let mut child = spawn(&home, &command, &args, &env)?;
    let stdin = child.stdin.take().ok_or("The program takes no input")?;
    app.state::<Programs>().0.lock().unwrap().insert(
        id.clone(),
        Program {
            pid: child.id().unwrap_or(0),
            stdin: Arc::new(tokio::sync::Mutex::new(stdin)),
        },
    );
    tauri::async_runtime::spawn(async move {
        follow(child, |event| {
            if matches!(event, Event::End(_)) {
                app.state::<Programs>().0.lock().unwrap().remove(&id);
            }
            let _ = on_event.send(event);
        })
        .await;
    });
    Ok(())
}

#[tauri::command]
pub async fn program_write(
    programs: State<'_, Programs>,
    id: String,
    text: String,
) -> Result<(), String> {
    let stdin = programs
        .0
        .lock()
        .unwrap()
        .get(&id)
        .map(|program| program.stdin.clone())
        .ok_or("The program has ended")?;
    let mut stdin = stdin.lock().await;
    stdin
        .write_all(text.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    stdin.flush().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn program_stop(programs: State<'_, Programs>, id: String) -> Result<(), String> {
    let program = programs.0.lock().unwrap().remove(&id);
    if let Some(program) = program {
        kill_tree(program.pid);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    const ECHO: (&str, &[&str]) = ("cmd", &["/V:ON", "/C", "set /p x= & echo !x!& echo bad>&2"]);
    #[cfg(unix)]
    const ECHO: (&str, &[&str]) = ("sh", &["-c", "read x; echo $x; echo bad >&2"]);

    #[tokio::test]
    async fn answers_input_and_ends_with_the_last_errors() {
        let (command, args) = ECHO;
        let args: Vec<String> = args.iter().map(ToString::to_string).collect();
        let mut child = spawn(&std::env::temp_dir(), command, &args, &HashMap::new()).unwrap();
        let mut stdin = child.stdin.take().unwrap();
        stdin.write_all(b"hello\n").await.unwrap();
        let events = Mutex::new(Vec::new());
        follow(child, |event| events.lock().unwrap().push(event)).await;
        assert_eq!(
            events.into_inner().unwrap(),
            [Event::Line("hello".into()), Event::End("bad".into())]
        );
    }

    #[test]
    fn names_a_program_that_does_not_exist() {
        let error = spawn(
            &std::env::temp_dir(),
            "no-such-program",
            &[],
            &HashMap::new(),
        )
        .unwrap_err();
        assert!(error.starts_with("Could not start no-such-program"));
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn runs_cmd_files_by_their_name() {
        let dir = std::env::temp_dir().join(format!("simplellm-program-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("tool.cmd"), "@echo %~1").unwrap();
        let tool = dir.join("tool");
        let args = ["two words & more".to_owned()];
        let child = spawn(&dir, tool.to_str().unwrap(), &args, &HashMap::new()).unwrap();
        let output = child.wait_with_output().await.unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(String::from_utf8_lossy(&output.stdout).starts_with("two words"));
    }
}
