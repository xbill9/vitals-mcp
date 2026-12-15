// Record the GNOME (Wayland) screen through gnome-shell's Screencast D-Bus API.
// GNOME stops a screencast when its caller disconnects, so this process holds the
// connection until the stop file appears, or until the time limit.
//   gjs scripts/screencast.js <out.mp4> <stopfile> [maxSeconds]
const { Gio, GLib } = imports.gi;
const [out, stopFile, maxS = '600'] = ARGV;
const bus = Gio.DBus.session;
const call = (method, params, type) => bus.call_sync('org.gnome.Shell.Screencast', '/org/gnome/Shell/Screencast',
  'org.gnome.Shell.Screencast', method, params, GLib.VariantType.new(type), Gio.DBusCallFlags.NONE, -1, null).deepUnpack();

const [ok, file] = call('Screencast', new GLib.Variant('(sa{sv})', [out, { framerate: new GLib.Variant('i', 30), 'draw-cursor': new GLib.Variant('b', true) }]), '(bs)');
if (!ok) { printerr('screencast refused'); imports.system.exit(1); }
print(`recording ${file}`);
const loop = new GLib.MainLoop(null, false);
const t0 = Date.now();
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
  if (GLib.file_test(stopFile, GLib.FileTest.EXISTS) || Date.now() - t0 > Number(maxS) * 1000) {
    const [stopped] = call('StopScreencast', null, '(b)');
    print(`stopped ${stopped} after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    loop.quit(); return false;
  }
  return true;
});
loop.run();
