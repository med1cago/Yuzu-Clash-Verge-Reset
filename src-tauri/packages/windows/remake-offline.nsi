Unicode true
ManifestDPIAware true
RequestExecutionLevel admin
SetCompressor /FINAL lzma
SetCompressorDictSize 32
CRCCheck force
!include MUI2.nsh
!include x64.nsh
!include WinVer.nsh
!include LogicLib.nsh
!define APP "Clash Verge重制版"
!define DIR "$PROGRAMFILES64\Clash Verge Remake"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClashVergeRemake"
!define SERVICE "clash_verge_service_dev"
!define EDGE "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "${APP}"
OutFile "${OUT}"
InstallDir "${DIR}"
VIProductVersion "${REMAKE_VERSION}.0"
VIAddVersionKey "ProductName" "Clash Verge 重制版"
VIAddVersionKey "ProductVersion" "${REMAKE_VERSION}"
VIAddVersionKey "FileVersion" "${REMAKE_VERSION}"
VIAddVersionKey "FileDescription" "Clash Verge重制版 · Windows x64 离线安装"
VIAddVersionKey "LegalCopyright" "Clash Verge Rev contributors · GPL-3.0"
!define MUI_ICON "${ROOT}\src-tauri\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装Clash Verge重制版 · ${REMAKE_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Clash Verge 重制版，适用于 Windows 10 和 11 x64。$\r$\n$\r$\n本安装包已内置内核、虚拟网卡组件、离线地理数据库和 WebView2 运行库。安装过程无需联网。$\r$\n$\r$\n请先退出已运行的 Verge。安装后从桌面启动，导入自己的订阅，按需开启虚拟网卡模式。"
!define MUI_FINISHPAGE_TEXT "请从桌面或开始菜单打开Clash Verge重制版，导入自己的订阅。$\r$\n$\r$\n要使用 TUN，请先关闭其他接管流量的虚拟网卡，再到首页的网络设置中开启虚拟网卡模式。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${ROOT}\LICENSE"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro Init
  SetShellVarContext all
  SetRegView 64
  StrCpy $INSTDIR "${DIR}"
  FindWindow $0 "Tauri Window" "Clash Verge"
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "请先从系统托盘退出 Clash Verge 和Clash Verge重制版，再重新运行此程序。" /SD IDOK
    Abort
  ${EndIf}
!macroend
Function .onInit
  ${IfNot} ${IsNativeAMD64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "需要 Windows 10 或 11 x64。" /SD IDOK
    Abort
  ${EndIf}
  !insertmacro Init
FunctionEnd
Function un.onInit
  !insertmacro Init
FunctionEnd

Section "Clash Verge重制版和离线运行库（必选）" Main
  SectionIn RO
  SetOutPath "$INSTDIR"
  SetRegView 32
  ReadRegStr $0 HKLM "${EDGE}" "pv"
  SetRegView 64
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    DetailPrint "正在安装本地 WebView2 运行库…"
    SetCompress off
    File "/oname=WebView2Setup.exe" "${RUNTIME}"
    SetCompress auto
    StrCpy $1 -1
    ExecWait '"$INSTDIR\WebView2Setup.exe" /silent /install' $1
    Delete "$INSTDIR\WebView2Setup.exe"
    SetRegView 32
    ReadRegStr $0 HKLM "${EDGE}" "pv"
    SetRegView 64
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      MessageBox MB_ICONSTOP "离线运行库安装失败（$1）。请重启系统后重试。" /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${EndIf}
  File "${PAYLOAD}\Clash Verge重制版.exe"
  File "${PAYLOAD}\verge-mihomo.exe"
  File "${PAYLOAD}\verge-mihomo-alpha.exe"
  File "${ROOT}\LICENSE"
  SetOutPath "$INSTDIR\resources"
  File "${PAYLOAD}\resources\Country.mmdb"
  File "${PAYLOAD}\resources\ASN.mmdb"
  File "${PAYLOAD}\resources\geoip.dat"
  File "${PAYLOAD}\resources\geosite.dat"
  SetOutPath "$INSTDIR\dev-service"
  File "${PAYLOAD}\dev-service\clash-verge-service.exe"
  File "${PAYLOAD}\dev-service\clash-verge-service-install.exe"
  File "${PAYLOAD}\dev-service\clash-verge-service-uninstall.exe"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "${KEY}" "DisplayName" "${APP}"
  WriteRegStr HKLM "${KEY}" "DisplayVersion" "${REMAKE_VERSION}"
  WriteRegStr HKLM "${KEY}" "DisplayIcon" "$INSTDIR\Clash Verge重制版.exe"
  WriteRegStr HKLM "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "${KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${KEY}" "NoRepair" 1
  CreateShortcut "$SMPROGRAMS\Clash Verge重制版.lnk" "$INSTDIR\Clash Verge重制版.exe"
  CreateShortcut "$DESKTOP\Clash Verge重制版.lnk" "$INSTDIR\Clash Verge重制版.exe"
SectionEnd

Section "安装并启动 TUN 系统服务（推荐）" Tun
  ReadRegStr $0 HKLM "SYSTEM\CurrentControlSet\Services\${SERVICE}" "ImagePath"
  ReadRegDWORD $1 HKLM "${KEY}" "OwnService"
  ${If} $0 != ""
  ${AndIf} $1 != 1
    DetailPrint "保留此计算机已有的重制版服务。"
    Goto done
  ${EndIf}
  DetailPrint "正在安装重制版虚拟网卡服务…"
  nsExec::ExecToLog '"$INSTDIR\dev-service\clash-verge-service-install.exe" --install-service --install-core "$INSTDIR\verge-mihomo.exe" --sha256 "${STABLE}" --install-core "$INSTDIR\verge-mihomo-alpha.exe" --sha256 "${ALPHA}"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "服务安装失败（$0）。主程序已安装，可从首页的虚拟网卡模式重试，无需下载。" /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  WriteRegDWORD HKLM "${KEY}" "OwnService" 1
  nsExec::ExecToLog '"$SYSDIR\sc.exe" config ${SERVICE} start= auto'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "服务已安装，但未能设置自动启动（$0）。" /SD IDOK
    SetErrorLevel 4
  ${EndIf}
  done:
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Main} "包含两个内核和离线组件。已有系统级 WebView2 时会跳过运行库安装。"
  !insertmacro MUI_DESCRIPTION_TEXT ${Tun} "新安装的独立服务随 Windows 启动。安装服务不会自动开启 TUN。取消勾选后仍可在应用内离线安装。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  ReadRegDWORD $0 HKLM "${KEY}" "OwnService"
  ReadRegStr $1 HKLM "SYSTEM\CurrentControlSet\Services\${SERVICE}" "ImagePath"
  ${If} $0 == 1
  ${AndIf} $1 != ""
    nsExec::ExecToLog '"$INSTDIR\dev-service\clash-verge-service-uninstall.exe"'
    Pop $2
    ${If} $2 != 0
      MessageBox MB_ICONSTOP "服务卸载失败（$2）。已保留程序文件，请退出应用后重试。" /SD IDOK
      SetErrorLevel 5
      Abort
    ${EndIf}
  ${EndIf}
  Delete "$DESKTOP\Clash Verge重制版.lnk"
  Delete "$SMPROGRAMS\Clash Verge重制版.lnk"
  Delete "$INSTDIR\dev-service\clash-verge-service-install.exe"
  Delete "$INSTDIR\dev-service\clash-verge-service-uninstall.exe"
  Delete "$INSTDIR\dev-service\clash-verge-service.exe"
  RMDir "$INSTDIR\dev-service"
  Delete "$INSTDIR\resources\Country.mmdb"
  Delete "$INSTDIR\resources\ASN.mmdb"
  Delete "$INSTDIR\resources\geoip.dat"
  Delete "$INSTDIR\resources\geosite.dat"
  RMDir "$INSTDIR\resources"
  Delete "$INSTDIR\verge-mihomo.exe"
  Delete "$INSTDIR\verge-mihomo-alpha.exe"
  Delete "$INSTDIR\Clash Verge重制版.exe"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKLM "${KEY}"
SectionEnd
