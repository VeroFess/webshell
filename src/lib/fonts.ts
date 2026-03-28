export const TERMINAL_FONT_STACK = [
  '"BlexMono Nerd Font"',
  '"Microsoft YaHei UI"',
  '"Microsoft YaHei"',
  '"Cascadia Mono"',
  '"SFMono-Regular"',
  'Consolas',
  'monospace'
].join(', ');

export interface FontProbeResult {
  primaryLoaded: boolean;
  cjkLoaded: boolean;
}

export async function probeTerminalFonts(): Promise<FontProbeResult> {
  if (!('fonts' in document)) {
    return {
      primaryLoaded: false,
      cjkLoaded: false
    };
  }

  try {
    await Promise.allSettled([
      document.fonts.load('14px "BlexMono Nerd Font"'),
      document.fonts.load('14px "Microsoft YaHei UI"')
    ]);
  } catch {
    // Fall through to runtime font checks.
  }

  return {
    primaryLoaded: document.fonts.check('14px "BlexMono Nerd Font"'),
    cjkLoaded: document.fonts.check('14px "Microsoft YaHei UI"')
  };
}
