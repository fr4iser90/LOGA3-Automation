; Inno Setup installer for LOGA3 Dienstplan (Windows, per-user, no admin needed).
; Built by scripts/build-desktop.js (target win32) when ISCC.exe is available:
;   iscc /DMyAppVersion=<x.y.z> /DSourceRoot=<dist\loga3-win-x64> loga3-setup.iss
;
; Per-user install to %LOCALAPPDATA%\Programs\LOGA3 keeps data/ + downloads/
; writable without elevation — end users must never hit a UAC prompt.

#define MyAppName "LOGA3 Dienstplan"
#define MyAppExeName "Loga3.exe"

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif
#ifndef SourceRoot
  #define SourceRoot "..\..\dist\loga3-win-x64"
#endif

[Setup]
AppId={{7d92c1e4-58b6-4f2a-9d3e-1c85f0a6b742}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=Patrick Böhme
AppPublisherURL=https://github.com/fr4iser90/LOGA3-Automation
DefaultDirName={localappdata}\Programs\LOGA3
DefaultGroupName=LOGA3 Dienstplan
DisableProgramGroupPage=yes
DisableDirPage=yes
DisableWelcomePage=no
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/normal
SolidCompression=yes
OutputDir=..\..
OutputBaseFilename=Loga3-Setup-{#MyAppVersion}-x64
UninstallDisplayName={#MyAppName}
WizardStyle=modern

[Languages]
Name: "deutsch"; MessagesFile: "compiler:Languages\German.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#SourceRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Leave user data alone unless the user opts in — data lives inside {app}
; (portable layout), so deleting the folder would remove credentials/PDFs.
Type: dirifempty; Name: "{app}"