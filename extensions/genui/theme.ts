const color = (name: string) => `var(--semantic-color-${name})`;
const font = "var(--semantic-typography-ui-primary-font-family)";

export const theme = {
  background: color("background-canvas"),
  foreground: color("background-canvas"),
  popoverBackground: color("background-surface"),
  textNeutralPrimary: color("text-primary"),
  textNeutralSecondary: color("text-secondary"),
  textNeutralLink: color("text-link"),
  textDangerPrimary: color("text-negative"),
  borderDefault: color("border-secondary"),
  intelligentBorder: color("border-secondary"),
  borderInteractive: color("border-primary"),
  intelligentBorderStrong: color("border-primary"),
  interactiveAccentDefault: color("background-fill-primary"),
  interactiveAccentHover: color("background-fill-primary-hover"),
  textAccentPrimary: color("text-on-primary-fill"),
  fontBody: font,
  fontHeading: font,
  fontLabel: font,
  fontNumbers: font,
} as const;
