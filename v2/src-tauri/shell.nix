# Nix shell for building the Tauri v2 Rust backend on NixOS.
#
# NixOS has no global pkg-config search path, so glib-sys/gobject-sys/
# webkit2gtk-sys/etc (pulled in transitively by the `tauri` crate) can't find
# their native libs outside a nix-shell. This shell provides pkg-config plus
# every native lib those -sys crates need (checked against Cargo.lock).
#
# Usage (run from this directory, or pass the full path to shell.nix):
#   nix-shell shell.nix --run "cargo build"
#   nix-shell shell.nix --run "cargo tauri dev"
#   nix-shell shell.nix --run "cargo tauri build"
{ pkgs ? import <nixpkgs> { } }:

pkgs.mkShell {
  nativeBuildInputs = [
    pkgs.pkg-config
  ];

  buildInputs = [
    pkgs.glib # glib-sys, gobject-sys, gio-sys
    pkgs.gtk3 # gtk-sys, gdk-sys, gdkx11-sys, gdkwayland-sys
    pkgs.cairo # cairo-sys-rs, cairo-gobject
    pkgs.pango # pango-sys
    pkgs.gdk-pixbuf # gdk-pixbuf-sys
    pkgs.atk # atk-sys
    pkgs.webkitgtk_4_1 # webkit2gtk-sys, javascriptcore-rs-sys (webkit2gtk-4.1 for Tauri v2)
    pkgs.libsoup_3 # soup3-sys
    pkgs.dbus # libdbus-sys
    pkgs.libappindicator-gtk3 # libappindicator-sys (tray icon support)
  ];

  shellHook = ''
    export PKG_CONFIG_PATH="${pkgs.lib.makeSearchPath "lib/pkgconfig" [
      pkgs.glib.dev
      pkgs.gtk3.dev
      pkgs.cairo.dev
      pkgs.pango.dev
      pkgs.gdk-pixbuf.dev
      pkgs.atk.dev
      pkgs.webkitgtk_4_1.dev
      pkgs.libsoup_3.dev
      pkgs.dbus.dev
      pkgs.libappindicator-gtk3
    ]}:$PKG_CONFIG_PATH"
  '';
}
