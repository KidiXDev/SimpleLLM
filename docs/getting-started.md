# Getting started

## Install

Download the file for your system from the [latest release](https://github.com/KidiXDev/SimpleLLM/releases/latest):

| System                        | File            |
| ----------------------------- | --------------- |
| Windows                       | `-setup.exe`    |
| macOS, Apple silicon or Intel | `.dmg`          |
| Debian, Ubuntu and similar    | `.deb`          |
| Any Linux, as one file        | `.AppImage`     |
| Any Linux, as a folder        | `x86_64.tar.gz` |

The other files on the page are used by the app to update itself.

### Windows

Run the installer, accept the license and choose the folder to install to. The app is installed for your user only, so it does not need administrator rights. Choose a folder you can write to. `C:\Program Files` is usually not one.

The installer is not signed with a paid Windows certificate, so Windows may show a "Windows protected your PC" message. Choose **More info → Run anyway** if you downloaded it from the link above.

### macOS

Open the `.dmg` and drag SimpleLLM to **Applications**. The app is not notarized by Apple, so macOS blocks it the first time. Open it once, then go to **System Settings → Privacy & Security** and click **Open Anyway**.

After an update, macOS may ask again whether SimpleLLM can use the keys it saved in your keychain.

### Linux

- **`.deb`**: open it with your software installer, or run `sudo apt install ./SimpleLLM_*.deb`.
- **`.AppImage`**: allow it to run with `chmod +x SimpleLLM_*.AppImage`, then open it.
- **`.tar.gz`**: extract it anywhere and run `simplellm` in the folder. It needs WebKitGTK 4.1, which is `libwebkit2gtk-4.1-0` on Debian and Ubuntu.

To save API keys, a password store such as GNOME Keyring or KWallet must be running.

## Add a provider

A provider is the service that runs the models. You need an account and an API key from one, or the address of a server you run yourself.

1. Open **Settings → Providers** and click **Add provider**.
2. Enter a name and the **Base URL**. It usually ends in `/v1`, such as `https://api.openai.com/v1`.
3. Enter your **API key**. Leave it empty if the server does not need one.
4. Click **Save**. The app loads the list of models by itself.

If a provider does not list its models, enter the name of one in **Model ID**.

The **Chat defaults** tab sets the system prompt, context limit and other options for every chat with that provider. Each chat can override them.

## Send a message

Start a new chat, pick a model and type. **Enter** sends the message and **Shift+Enter** starts a new line. **Ctrl+K** (**Cmd+K** on macOS) opens a menu to jump to any chat or page.

## Updates

SimpleLLM looks for a new version when it starts. Click **Install and restart** in the message to update. You can also check in **Settings → About**.

Installing closes the app, so let running replies finish first. With the `.deb`, your system asks for your password.
