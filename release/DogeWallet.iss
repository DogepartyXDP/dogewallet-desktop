; DogeWallet Inno Setup definition for non-interactive release builds

#ifndef AppVersion
  #error AppVersion must be supplied with /DAppVersion=...
#endif
#ifndef Arch
  #error Arch must be supplied with /DArch=x64 or /DArch=ia32
#endif
#ifndef BuildDir
  #error BuildDir must point to the complete Windows build folder
#endif

#if Arch == "x64"
  #define ArchLabel "win64"
#elif Arch == "ia32"
  #define ArchLabel "win32"
#else
  #error Unsupported Arch value
#endif

[Setup]
AppName=DogeWallet
AppVersion={#AppVersion}
DefaultDirName={pf}\DogeWallet
DefaultGroupName=DogeWallet
UninstallDisplayIcon={app}\DogeWallet.exe
Compression=lzma2
SolidCompression=yes
OutputBaseFilename=DogeWallet.{#ArchLabel}
#if Arch == "x64"
; Windows 11 on ARM runs the x64 build under emulation
ArchitecturesAllowed=x64 arm64
ArchitecturesInstallIn64BitMode=x64 arm64
#endif
MinVersion=10.0

[Registry]
Root: HKCR; Subkey: "dogecoin"; ValueType: "string"; ValueData: "URL:dogecoin Protocol"; Flags: uninsdeletekey
Root: HKCR; Subkey: "dogecoin"; ValueType: "string"; ValueName: "URL Protocol"; ValueData: ""
Root: HKCR; Subkey: "dogecoin\DefaultIcon"; ValueType: "string"; ValueData: "{app}\DogeWallet.exe,0"
Root: HKCR; Subkey: "dogecoin\shell\open\command"; ValueType: "string"; ValueData: """{app}\DogeWallet.exe"" ""%1"""
Root: HKCR; Subkey: "dogeparty"; ValueType: "string"; ValueData: "URL:dogeparty Protocol"; Flags: uninsdeletekey
Root: HKCR; Subkey: "dogeparty"; ValueType: "string"; ValueName: "URL Protocol"; ValueData: ""
Root: HKCR; Subkey: "dogeparty\DefaultIcon"; ValueType: "string"; ValueData: "{app}\DogeWallet.exe,0"
Root: HKCR; Subkey: "dogeparty\shell\open\command"; ValueType: "string"; ValueData: """{app}\DogeWallet.exe"" ""%1"""
Root: HKCR; Subkey: "dogewallet"; ValueType: "string"; ValueData: "URL:dogewallet Protocol"; Flags: uninsdeletekey
Root: HKCR; Subkey: "dogewallet"; ValueType: "string"; ValueName: "URL Protocol"; ValueData: ""
Root: HKCR; Subkey: "dogewallet\DefaultIcon"; ValueType: "string"; ValueData: "{app}\DogeWallet.exe,0"
Root: HKCR; Subkey: "dogewallet\shell\open\command"; ValueType: "string"; ValueData: """{app}\DogeWallet.exe"" ""%1"""

[Messages]
WelcomeLabel1=Welcome to [name] Setup Wizard
WelcomeLabel2=This will install [name] on your computer.%n%nIt is recommended that you close all other applications before continuing.

[Files]
Source: "{#BuildDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\DogeWallet"; Filename: "{app}\DogeWallet.exe"
Name: "{commondesktop}\DogeWallet"; Filename: "{app}\DogeWallet.exe"
