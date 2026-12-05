' Mo Con Cat Edit Video khong hien cua so dong lenh.
' Tham so "restart": khoi dong lai may chu sau khi cap nhat, giu nguyen cua so dang mo.
Option Explicit
Dim shell, fso, folder, code, extra
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
If Not fso.FolderExists(folder & "\data") Then fso.CreateFolder(folder & "\data")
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
