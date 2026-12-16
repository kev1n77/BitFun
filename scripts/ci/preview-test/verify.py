import sys, pathlib, tarfile, zipfile, plistlib, json, os
root=pathlib.Path('rehearsal-files')
version=os.environ['VERSION']
stem='OpenBitFun-Desktop-'+version+'-'
legacy=version=='1.0.13'
channel={'2.0.0-beta.5':'channel-test-beta-bridge','1.0.13':'channel-test-v1'}.get(version,'channel-v2-preview')
url=f'https://github.com/kev1n77/BitFun/releases/download/{channel}/latest-v1.json'.encode()
def verify(data):
    assert url in data, 'missing '+url.decode()
    if version=='2.0.0-beta.5':
        assert b'/channel-v2-preview/latest-v1.json' not in data
    print('Confirmed compiled endpoint',url.decode())
with tarfile.open(root/(stem+'macos-arm64.app.tar.gz')) as mac:
    files={m.name.lstrip('./'):m for m in mac.getmembers()}
    prefix='OpenBitFun.app/Contents/'
    assert plistlib.loads(mac.extractfile(files[prefix+'Info.plist']).read())['CFBundleShortVersionString']==version
    assert prefix+'MacOS/openbitfun-desktop' in files
    if not legacy:
        assert prefix+'Resources/nsh/bundle.nshc' in files and prefix+'MacOS/OpenBitFun' in files
    verify(mac.extractfile(files[prefix+('MacOS/openbitfun-desktop' if legacy else 'Frameworks/libopenbitfun_desktop_lib.dylib')]).read())
if legacy:
    verify(pathlib.Path('base/usr/bin/openbitfun-desktop').read_bytes())
    sys.exit()
with tarfile.open(root/(stem+'linux-x64.tar.gz')) as linux:
    assert json.load(linux.extractfile('OpenBitFun/openbitfun-package.json'))['version']==version
    assert linux.getmember('OpenBitFun/openbitfun-nsh').mode&0o111
    for f in ['nsh/app.json','nsh/bundle.nshc']: assert linux.getmember('OpenBitFun/'+f).isfile()
    verify(linux.extractfile('OpenBitFun/libopenbitfun_desktop_lib.so').read())
with zipfile.ZipFile(root/(stem+'windows-x64.zip')) as windows:
    assert json.loads(windows.read('OpenBitFun/openbitfun-package.json'))['version']==version
    for f in ['openbitfun-desktop.exe','nsh/app.json','nsh/bundle.nshc']: assert 'OpenBitFun/'+f in windows.namelist()
    verify(windows.read('OpenBitFun/openbitfun_desktop_lib.dll'))
if version=='2.0.0-preview':
    data=(root/(stem+'windows-x64-from-v1.exe')).read_bytes()
    assert data.startswith(b'MZ') and b'NullsoftInst' in data and b'OPENBITFUN_MAINTENANCE_V1' not in data
