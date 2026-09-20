' TaoluWatchdog 计划任务的静默包装。wscript 本身无控制台，且以隐藏窗口方式
' 运行一轮 watchdog.ps1 并等待其结束（True）——等待是为了让任务的
' MultipleInstances=IgnoreNew 继续挡住并发轮次。计划任务 action 指向本文件：
'   wscript.exe "D:\sqtl\architect\launch\watchdog-run.vbs"
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""D:\sqtl\architect\launch\watchdog.ps1""", 0, True
