' Mo Con Cat Edit Video khong hien cua so dong lenh.
' Tham so "restart": khoi dong lai may chu sau khi cap nhat, giu nguyen cua so dang mo.
Option Explicit
Dim shell, fso, folder, code, extra
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
' Thieu Node.js hoac FFmpeg thi mo Chay Tool.bat co cua so, de hoi cai.
If shell.Run("cmd /c where node >nul 2>nul && where ffmpeg >nul 2>nul", 0, True) <> 0 Then
  shell.Run """" & folder & "\Chay Tool.bat""", 1, False
  WScript.Quit
End If
If Not fso.FolderExists(folder & "\data") Then fso.CreateFolder(folder & "\data")
' May chu cu van con chay ngam (vua tat cua so chua kip thoat) thi no dang giu file app.log:
' chay them mot ban nua se loi "ma loi 1". Khi do chi can mo lai cua so cho may chu dang chay.
If WScript.Arguments.Count = 0 Then
  If shell.Run("cmd /c curl -s -f -m 3 -o nul http://127.0.0.1:5178/api/version", 0, True) = 0 Then
    shell.Run "cmd /c start """" msedge --app=http://127.0.0.1:5178", 0, False
    WScript.Quit
  End If
End If
extra = ""
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments(0) = "restart" Then
    extra = " --restarted"
    WScript.Sleep 1200
  End If
End If
code = shell.Run("cmd /c node server\index.js --app" & extra & " > data\app.log 2>&1", 0, True)
If code <> 0 Then
  MsgBox "Khong mo duoc Con Cat Edit Video (ma loi " & code & ")." & vbCrLf & "Xem chi tiet trong file data\app.log, hoac chay file Chay Tool.bat.", 16, "Con Cat Edit Video"
End If
