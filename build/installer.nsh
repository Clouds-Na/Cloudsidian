; Cloudsidian 自定义 NSIS 安装脚本
; 提供“附加任务”向导页：创建桌面快捷方式 / 开始菜单快捷方式 / 开机自动启动

!include "MUI2.nsh"
!include nsDialogs.nsh
!include LogicLib.nsh

!ifndef BUILD_UNINSTALLER
  Var CloudsidianOptionsDialog
  Var CloudsidianDesktopCheckbox
  Var CloudsidianStartMenuCheckbox
  Var CloudsidianAutoStartCheckbox
  Var CloudsidianCreateDesktop
  Var CloudsidianCreateStartMenu
  Var CloudsidianAutoStart
!endif

; 页面出现前初始化默认选项：桌面快捷方式开、开始菜单开、开机自启关
!macro customInit
  StrCpy $CloudsidianCreateDesktop "1"
  StrCpy $CloudsidianCreateStartMenu "1"
  StrCpy $CloudsidianAutoStart "0"
!macroend

!ifndef BUILD_UNINSTALLER
  !macro customPageAfterChangeDir
    Page custom fnCloudsidianOptionsPageCreate fnCloudsidianOptionsPageLeave
  !macroend

  Function fnCloudsidianOptionsPageCreate
    !insertmacro MUI_HEADER_TEXT "选择附加任务" "选择安装程序需要一并完成的操作，安装完成后仍可手动调整。"

    nsDialogs::Create 1018
    Pop $CloudsidianOptionsDialog
    ${If} $CloudsidianOptionsDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0u 0u 300u 20u "请选择要创建的快捷方式以及是否随系统启动："
    Pop $0

    ${NSD_CreateCheckBox} 10u 32u 280u 20u "创建桌面快捷方式"
    Pop $CloudsidianDesktopCheckbox
    ${If} $CloudsidianCreateDesktop == "1"
      ${NSD_Check} $CloudsidianDesktopCheckbox
    ${EndIf}

    ${NSD_CreateCheckBox} 10u 58u 280u 20u "创建开始菜单快捷方式"
    Pop $CloudsidianStartMenuCheckbox
    ${If} $CloudsidianCreateStartMenu == "1"
      ${NSD_Check} $CloudsidianStartMenuCheckbox
    ${EndIf}

    ${NSD_CreateCheckBox} 10u 84u 280u 20u "开机时自动启动 Cloudsidian"
    Pop $CloudsidianAutoStartCheckbox
    ${If} $CloudsidianAutoStart == "1"
      ${NSD_Check} $CloudsidianAutoStartCheckbox
    ${EndIf}

    ${NSD_CreateLabel} 10u 118u 280u 44u "提示：开机自启会写入当前用户的启动项，卸载 Cloudsidian 时会自动移除；笔记文件不会被删除。"
    Pop $0

    nsDialogs::Show
  FunctionEnd

  Function fnCloudsidianOptionsPageLeave
    ${NSD_GetState} $CloudsidianDesktopCheckbox $CloudsidianCreateDesktop
    ${NSD_GetState} $CloudsidianStartMenuCheckbox $CloudsidianCreateStartMenu
    ${NSD_GetState} $CloudsidianAutoStartCheckbox $CloudsidianAutoStart
  FunctionEnd
!endif

; 安装时按勾选结果创建快捷方式、写入开机自启
!macro customInstall
  ${If} $CloudsidianCreateDesktop == "1"
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${Else}
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  ${EndIf}

  ${If} $CloudsidianCreateStartMenu == "1"
    CreateShortCut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${Else}
    Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
  ${EndIf}

  ${If} $CloudsidianAutoStart == "1"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cloudsidian" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${Else}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cloudsidian"
  ${EndIf}
!macroend

; 卸载时清理开机自启与快捷方式（笔记和用户数据不删除）
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cloudsidian"
  Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
!macroend
