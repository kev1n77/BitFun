#!/usr/bin/env bash
# Exercise the legacy dpkg path, keeping both package identity and restart path.
set -euo pipefail
old=OpenBitFun-Desktop-1.0.13-linux-x64.deb
deps="libgtk-4-1, libadwaita-1-0, libwebkitgtk-6.0-4, libxdo3, libtesseract5, libasound2t64, libgstreamer1.0-0, libgstreamer-plugins-base1.0-0"
if [[ "$VERSION" == 1.0.13 ]]; then
  dpkg-deb -R "rehearsal-files/$old" base
  test -x base/usr/bin/openbitfun-desktop
  # The updater runs dpkg -i without dependency resolution. Install NSH's
  # GTK4 runtime with the starting fixture using apt on Ubuntu 24.04.
  sed -i "/^Depends:/s/$/, $deps/" base/DEBIAN/control
  grep -F 'libwebkitgtk-6.0-4' base/DEBIAN/control
  dpkg-deb --root-owner-group -Zxz -z2 -b base "rehearsal-files/$old"
  exit
fi
test "$VERSION" = 2.0.0-preview
gh release download v1.0.13 -p "$old" -D starting
package=$(dpkg-deb -f "starting/$old" Package)
[[ "$package" =~ ^[a-z0-9][a-z0-9.+-]*$ ]]
test "$(dpkg-deb -f "starting/$old" Architecture)" = amd64
out=OpenBitFun-Desktop-$VERSION-linux-x64.deb
mkdir -p package/{DEBIAN,opt,usr/bin,usr/share/applications,usr/share/pixmaps}
tar -xzf "rehearsal-files/OpenBitFun-Desktop-$VERSION-linux-x64.tar.gz" -C package/opt
app=package/opt/OpenBitFun
test -x "$app/openbitfun-nsh"
ln -s /opt/OpenBitFun/openbitfun-nsh package/usr/bin/openbitfun-desktop
sed -e 's|^Exec=.*|Exec=/usr/bin/openbitfun-desktop %U|' -e 's/^Icon=.*/Icon=openbitfun-desktop/' \
  "$app/"*.desktop > package/usr/share/applications/OpenBitFun.desktop
cp "$app/"*.png package/usr/share/pixmaps/openbitfun-desktop.png
cat >package/DEBIAN/control <<EOF
Package: $package
Version: 2.0.0~preview
Architecture: amd64
Maintainer: OpenBitFun Test <noreply@github.com>
Depends: $deps
Description: OpenBitFun desktop preview upgrade rehearsal
EOF
dpkg-deb --root-owner-group -Zxz -z2 -b package "rehearsal-files/$out"
sudo apt-get update
sudo apt-get install -y --no-install-recommends "./starting/$old"
test -x /usr/bin/openbitfun-desktop
sudo dpkg -i "rehearsal-files/$out"
test "$(readlink -f /usr/bin/openbitfun-desktop)" = /opt/OpenBitFun/openbitfun-nsh
test "$(dpkg-query -W -f='${Version}' "$package")" = '2.0.0~preview'
jq -e '.version=="2.0.0-preview"' /opt/OpenBitFun/openbitfun-package.json
ldd /opt/OpenBitFun/{openbitfun-nsh,libopenbitfun_desktop_lib.so} > deps.txt
if grep -F 'not found' deps.txt; then exit 1; fi
