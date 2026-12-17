Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
shell.CurrentDirectory = fs.GetParentFolderName(WScript.ScriptFullName)
result = shell.Run("""..\bin\node.exe"" server.js --open", 0, True)
If result <> 0 Then MsgBox "Clipper could not start. Close any other Clipper windows and run Install Clipper again.", 48, "Clipper"
