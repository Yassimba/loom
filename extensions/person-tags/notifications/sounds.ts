const MAC = ["Basso", "Blow", "Bottle", "Frog", "Funk", "Glass", "Hero", "Morse", "Ping", "Pop", "Purr", "Sosumi", "Submarine", "Tink"];

const WINDOWS = { Default: "Default", Message: "IM", Mail: "Mail", Reminder: "Reminder", "Text message": "SMS" };
const LINUX = { Message: "message-new-instant", Mail: "message-new-email", Complete: "complete", Bell: "bell" };

const idsOn = (platform: NodeJS.Platform): Record<string, string> =>
  platform === "darwin" ? Object.fromEntries(["Glass", ...MAC].map((name) => [name, name])) : platform === "win32" ? WINDOWS : LINUX;

export const NO_SOUND = "None";
export const soundsOn = (platform: NodeJS.Platform) => [NO_SOUND, ...Object.keys(idsOn(platform))];
export const standardSound = (platform: NodeJS.Platform) => Object.keys(idsOn(platform))[0] ?? NO_SOUND;
export const soundId = (platform: NodeJS.Platform, sound: string) => idsOn(platform)[sound] ?? "";
