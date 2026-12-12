# FRAGLINE — RPM spec (noarch: the payload is JavaScript)
#
# Not built in this repository's build environment because `rpmbuild` is not
# installed there. Build it on Fedora/RHEL/openSUSE with:
#
#   rpmbuild -bb packaging/rpm/fragline.spec \
#            --define "_sourcedir $PWD/dist" \
#            --define "_topdir $PWD/dist/rpmbuild"
#
# Expected source: dist/FRAGLINE-<version>-linux-x64.tar.gz

Name:           fragline
Version:        1.1.0
Release:        1%{?dist}
Summary:        FRAGLINE — competitive arena FPS
License:        Proprietary
URL:            https://github.com/ShivyNimy/Rvls
Source0:        FRAGLINE-%{version}-linux-x64.tar.gz
BuildArch:      noarch
Requires:       nodejs >= 20
Recommends:     chromium
AutoReqProv:    no

%description
A server-authoritative multiplayer arena shooter with seven modes, three maps
and seven weapons. The package ships the game server, the client and a desktop
launcher that opens a dedicated app window.

Accounts, progression and inventories are stored on the machine that runs the
server, so a single install can host a LAN party.

%prep
%setup -q -n FRAGLINE-%{version}-linux-x64

%build
# nothing to compile: the client is ES modules, the server is Node

%install
mkdir -p %{buildroot}/usr/lib/fragline
cp -a fragline/. %{buildroot}/usr/lib/fragline/
mkdir -p %{buildroot}/usr/bin
install -m 0755 bin/fragline %{buildroot}/usr/bin/fragline
install -d %{buildroot}/usr/share/applications
install -m 0644 fragline/desktop/assets/fragline.desktop %{buildroot}/usr/share/applications/fragline.desktop
for size in 32 64 128 256 512; do
  install -d %{buildroot}/usr/share/icons/hicolor/${size}x${size}/apps
  install -m 0644 fragline/desktop/assets/hicolor/fragline-${size}.png \
    %{buildroot}/usr/share/icons/hicolor/${size}x${size}/apps/fragline.png
done
install -d %{buildroot}/usr/share/doc/fragline
cp README.md %{buildroot}/usr/share/doc/fragline/README.md

%post
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || :
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || :
fi

%files
/usr/bin/fragline
/usr/lib/fragline
/usr/share/applications/fragline.desktop
/usr/share/icons/hicolor/*/apps/fragline.png
/usr/share/doc/fragline/README.md

%changelog
* Sat Dec 12 2026 FRAGLINE Team <team@fragline.invalid> - 1.1.0-1
- Installable app: Linux package, portable archives, PWA install
- Touch controls with a layout editor, gamepad support
- Five graphics presets with hardware detection and dynamic resolution
