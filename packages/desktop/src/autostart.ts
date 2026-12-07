const q = (s: string) => `"${s.replace(/(["\\$`])/g, '\\$1')}"`;
export const linuxDesktopEntry = (argv: string[]) =>
  `[Desktop Entry]\nType=Application\nName=Focus\nComment=Focus timer and site gate\nExec=${argv.map(q).join(' ')} --hidden\nX-GNOME-Autostart-enabled=true\nTerminal=false\n`;
/**
 * The command that starts this app later (at login, or from the browser link). An AppImage runs from a temporary folder that
 * changes every launch, so it must be started through the AppImage file itself ($APPIMAGE), never through process.execPath.
 */
export function stableLaunch(o: { packaged: boolean; execPath: string; appPath: string; env: Record<string, string | undefined> }): string[] {
  if (o.env.APPIMAGE) return [o.env.APPIMAGE];
  return o.packaged ? [o.execPath] : [o.execPath, o.appPath];
}
