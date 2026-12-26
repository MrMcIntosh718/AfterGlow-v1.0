AFTERGLOW DEVELOPER DASHBOARD

INSTALL
1. Put AfterGlow_Developer_Dashboard.py and Launch-AfterGlow-Dashboard.bat
   in the same folder. Recommended: C:\Users\Professor X\Downloads\AfterGlow-v1.0
2. Double-click Launch-AfterGlow-Dashboard.bat.
3. Use Browse if your project is in another folder.
4. Click Start server.

FEATURES
- Start/stop/restart npm run dev.
- Live searchable terminal output and log export.
- HTTP health check for the configured localhost port.
- CPU, RAM, and server uptime monitoring (Windows built-in APIs).
- Project folder, VS Code, PowerShell, browser, and GitHub shortcuts.
- Diagnostics for Node, npm, Git, package.json, scripts, port, and .env.local presence.
- Optional npm run build if package.json defines a build script.
- Saves project folder and port in %USERPROFILE%\.afterglow_dashboard.json.

SAFETY
- Does not edit source code, package.json, dependencies, or environment files.
- Checks .env.local presence only; never reads or displays its values.
- Refuses to start if the configured port is already responding.
- Stops the managed server process tree using taskkill on Windows.
- Build runs only the existing npm run build script.
- No deployment action is included; deployment target and credentials require approval.

REQUIREMENTS
Windows 10/11, Python 3 with Tkinter, Node.js/npm.
VS Code shortcut requires the `code` command on PATH.
