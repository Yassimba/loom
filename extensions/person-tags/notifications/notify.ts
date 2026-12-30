import { execFile } from "node:child_process";
import { soundId } from "./sounds.ts";

type Command = { program: string; args: string[]; env?: Record<string, string> };

const MAC = [
  "on run {heading, body, tone}",
  'if tone is "" then',
  "display notification body with title heading",
  "else",
  "display notification body with title heading sound name tone",
  "end if",
  "end run",
];

// Windows shows notifications only from apps it knows, so use PowerShell's id.
const WINDOWS = `
$ErrorActionPreference = 'Stop'
$type = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = $type::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $xml.GetElementsByTagName('text')
$texts.Item(0).AppendChild($xml.CreateTextNode($env:PI_NOTIFY_TITLE)) > $null
$texts.Item(1).AppendChild($xml.CreateTextNode($env:PI_NOTIFY_BODY)) > $null
$audio = $xml.CreateElement('audio')
if ($env:PI_NOTIFY_SOUND) { $audio.SetAttribute('src', "ms-winsoundevent:Notification.$env:PI_NOTIFY_SOUND") }
else { $audio.SetAttribute('silent', 'true') }
$xml.DocumentElement.AppendChild($audio) > $null
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
$type::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`;

export function notifyCommand(platform: NodeJS.Platform, title: string, body: string, sound: string): Command {
  const tone = soundId(platform, sound);
  // Arguments can't contain a null character.
  const [heading, text] = [title, body].map((words) => words.replaceAll("\0", "")) as [string, string];
  if (platform === "darwin") return { program: "osascript", args: [...MAC.flatMap((line) => ["-e", line]), "--", heading, text, tone] };
  if (platform === "win32")
    return {
      program: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS, "utf16le").toString("base64")],
      env: { PI_NOTIFY_TITLE: heading, PI_NOTIFY_BODY: text, PI_NOTIFY_SOUND: tone },
    };
  const plain = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\\", "\\\\");
  return { program: "notify-send", args: ["--app-name=Pi Roam", ...(tone ? [`--hint=string:sound-name:${tone}`] : []), "--", heading, plain] };
}

export function notify(title: string, body: string, sound: string): Promise<void> {
  const { program, args, env } = notifyCommand(process.platform, title, body, sound);
  return new Promise((resolve, reject) => {
    execFile(program, args, { env: { ...process.env, ...env }, timeout: 20_000, windowsHide: true }, (error) => (error ? reject(error) : resolve()));
  });
}
