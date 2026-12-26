import ctypes, json, os, queue, shutil, socket, subprocess, threading, time, urllib.request, urllib.error, webbrowser
from datetime import datetime
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox

TITLE = "AfterGlow Developer Dashboard"
DEFAULT_PROJECT = Path(r"C:\Users\Professor X\Downloads\AfterGlow-v1.0")
GITHUB = "https://github.com/MrMcIntosh718/AfterGlow-v1.0"
CONFIG = Path.home() / ".afterglow_dashboard.json"
BG, PANEL, ALT = "#0b1220", "#111c2e", "#17243a"
FG, MUTED, BLUE, GREEN, RED, AMBER = "#e7eef9", "#94a3b8", "#55a6ff", "#35c98a", "#ff647c", "#f6bd60"


def cpu_percent():
    if os.name != "nt":
        return None
    class FT(ctypes.Structure):
        _fields_ = [("lo", ctypes.c_ulong), ("hi", ctypes.c_ulong)]
    def val(x): return (x.hi << 32) | x.lo
    try:
        idle, kernel, user = FT(), FT(), FT()
        if not ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
            return None
        now = (val(idle), val(kernel), val(user))
        old = getattr(cpu_percent, "old", None)
        cpu_percent.old = now
        if old is None: return None
        total = now[1]-old[1] + now[2]-old[2]
        return max(0, min(100, (1-(now[0]-old[0])/total)*100)) if total > 0 else None
    except Exception:
        return None


def memory_stats():
    if os.name != "nt": return None
    class MEM(ctypes.Structure):
        _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong),
                    ("total", ctypes.c_ulonglong), ("avail", ctypes.c_ulonglong),
                    ("page", ctypes.c_ulonglong), ("pageavail", ctypes.c_ulonglong),
                    ("virt", ctypes.c_ulonglong), ("virtavail", ctypes.c_ulonglong),
                    ("ext", ctypes.c_ulonglong)]
    try:
        m = MEM(); m.length = ctypes.sizeof(m)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)): return None
        total, avail = m.total/1024**3, m.avail/1024**3
        return m.load, total-avail, total
    except Exception:
        return None


class Dashboard:
    def __init__(self, root):
        self.root = root
        self.root.title(TITLE)
        self.root.geometry("1100x740")
        self.root.minsize(900, 630)
        self.root.configure(bg=BG)
        try:
            cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
        except Exception:
            cfg = {}
        self.project = tk.StringVar(value=cfg.get("project", str(DEFAULT_PROJECT)))
        self.port = tk.StringVar(value=str(cfg.get("port", 3000)))
        self.health = tk.StringVar(value="Not checked")
        self.cpu = tk.StringVar(value="—")
        self.ram = tk.StringVar(value="—")
        self.uptime = tk.StringVar(value="—")
        self.process = self.build_process = None
        self.started = None
        self.events = queue.Queue()
        self.logs = []
        self.filter = tk.StringVar()
        self.closing = False
        self._style()
        self._ui()
        self.log("Dashboard ready.")
        self.root.protocol("WM_DELETE_WINDOW", self.close)
        self.root.after(100, self.drain)
        self.root.after(500, self.metrics)
        self.root.after(1500, self.health_loop)
        self.diagnostics()

    def _style(self):
        s = ttk.Style()
        try: s.theme_use("clam")
        except tk.TclError: pass
        s.configure(".", font=("Segoe UI", 10))
        s.configure("TFrame", background=BG)
        s.configure("Panel.TFrame", background=PANEL)
        s.configure("TLabel", background=BG, foreground=FG)
        s.configure("Muted.TLabel", background=BG, foreground=MUTED)
        s.configure("Panel.TLabel", background=PANEL, foreground=FG)
        s.configure("Title.TLabel", background=BG, foreground=FG, font=("Segoe UI", 22, "bold"))
        s.configure("CardTitle.TLabel", background=PANEL, foreground=MUTED, font=("Segoe UI", 9, "bold"))
        s.configure("CardValue.TLabel", background=PANEL, foreground=FG, font=("Segoe UI", 17, "bold"))
        s.configure("TButton", padding=(11, 8), background=ALT, foreground=FG)
        s.map("TButton", background=[("active", "#263b59"), ("disabled", "#263142")])
        s.configure("Accent.TButton", padding=(14, 9), background=BLUE, foreground="#071426",
                    font=("Segoe UI", 10, "bold"))
        s.map("Accent.TButton", background=[("active", "#82bdff"), ("disabled", "#43556c")])
        s.configure("TEntry", fieldbackground=ALT, foreground=FG, insertcolor=FG, padding=7)
        s.configure("TNotebook", background=BG, borderwidth=0)
        s.configure("TNotebook.Tab", background=ALT, foreground=MUTED, padding=(15, 9))
        s.map("TNotebook.Tab", background=[("selected", PANEL)], foreground=[("selected", FG)])

    def _ui(self):
        shell = ttk.Frame(self.root, padding=20); shell.pack(fill="both", expand=True)
        head = ttk.Frame(shell); head.pack(fill="x", pady=(0, 15))
        ttk.Label(head, text="AFTERGLOW", style="Title.TLabel").pack(side="left")
        ttk.Label(head, text="  DEVELOPER CONTROL CENTER  /  v1.0", style="Muted.TLabel").pack(side="left", pady=(9,0))
        self.pill = tk.Label(head, text="● STOPPED", bg="#263142", fg=MUTED, padx=14, pady=9,
                             font=("Segoe UI", 10, "bold")); self.pill.pack(side="right")

        p = ttk.Frame(shell, style="Panel.TFrame", padding=12); p.pack(fill="x", pady=(0, 13))
        ttk.Label(p, text="PROJECT DIRECTORY", style="CardTitle.TLabel").pack(anchor="w")
        r = ttk.Frame(p, style="Panel.TFrame"); r.pack(fill="x", pady=(6,0))
        ttk.Entry(r, textvariable=self.project).pack(side="left", fill="x", expand=True)
        ttk.Button(r, text="Browse", command=self.browse).pack(side="left", padx=7)
        ttk.Label(r, text="PORT", style="Panel.TLabel").pack(side="left", padx=(12,5))
        ttk.Entry(r, textvariable=self.port, width=7).pack(side="left")
        ttk.Button(r, text="Save", command=self.save).pack(side="left", padx=(7,0))

        cards = ttk.Frame(shell); cards.pack(fill="x", pady=(0,13))
        for i, (label, var) in enumerate((("SERVER HEALTH",self.health),("CPU UTILIZATION",self.cpu),
                                           ("SYSTEM MEMORY",self.ram),("SERVER UPTIME",self.uptime))):
            cards.columnconfigure(i, weight=1)
            c = ttk.Frame(cards, style="Panel.TFrame", padding=12)
            c.grid(row=0,column=i,sticky="nsew",padx=(0 if i==0 else 6,6))
            ttk.Label(c,text=label,style="CardTitle.TLabel").pack(anchor="w")
            ttk.Label(c,textvariable=var,style="CardValue.TLabel").pack(anchor="w",pady=(6,0))

        buttons = ttk.Frame(shell); buttons.pack(fill="x", pady=(0,13))
        self.start_btn = ttk.Button(buttons,text="▶ Start server",style="Accent.TButton",command=self.start)
        self.start_btn.pack(side="left",padx=(0,6))
        self.stop_btn = ttk.Button(buttons,text="■ Stop server",command=self.stop,state="disabled")
        self.stop_btn.pack(side="left",padx=6)
        self.restart_btn = ttk.Button(buttons,text="↻ Restart",command=self.restart); self.restart_btn.pack(side="left",padx=6)
        ttk.Button(buttons,text="Open browser",command=self.open_browser).pack(side="left",padx=6)
        ttk.Button(buttons,text="Run build",command=self.build).pack(side="left",padx=6)

        nb=ttk.Notebook(shell); nb.pack(fill="both",expand=True)
        home=ttk.Frame(nb,style="Panel.TFrame",padding=14)
        logs=ttk.Frame(nb,style="Panel.TFrame",padding=12)
        diag=ttk.Frame(nb,style="Panel.TFrame",padding=12)
        nb.add(home,text="Dashboard"); nb.add(logs,text="Logs"); nb.add(diag,text="Diagnostics")
        home.columnconfigure((0,1),weight=1); home.rowconfigure(1,weight=1)
        ttk.Label(home,text="Quick actions",style="Panel.TLabel",font=("Segoe UI",13,"bold")).grid(row=0,column=0,sticky="w",pady=(0,9))
        actions=ttk.Frame(home,style="Panel.TFrame"); actions.grid(row=1,column=0,sticky="nsew",padx=(0,10))
        for label,fn in (("Open project folder",self.open_folder),("Open in VS Code",self.open_code),
                         ("Open PowerShell here",self.open_shell),("Check server health",self.check_health),
                         ("Export logs",self.export)):
            ttk.Button(actions,text=label,command=fn).pack(fill="x",pady=5)
        info=ttk.Frame(home,style="Panel.TFrame",padding=12); info.grid(row=1,column=1,sticky="nsew")
        ttk.Label(info,text="Environment overview",style="Panel.TLabel",font=("Segoe UI",13,"bold")).pack(anchor="w",pady=(0,8))
        self.env=tk.Text(info,bg=ALT,fg=FG,relief="flat",wrap="word",height=10,padx=9,pady=9,font=("Consolas",9),state="disabled")
        self.env.pack(fill="both",expand=True)

        lr=ttk.Frame(logs,style="Panel.TFrame"); lr.pack(fill="x",pady=(0,8))
        ttk.Label(lr,text="Filter",style="Panel.TLabel").pack(side="left")
        ttk.Entry(lr,textvariable=self.filter,width=30).pack(side="left",padx=8)
        self.filter.trace_add("write",lambda *_:self.render_logs())
        ttk.Button(lr,text="Clear",command=self.clear).pack(side="right")
        ttk.Button(lr,text="Export",command=self.export).pack(side="right",padx=7)
        self.logbox=tk.Text(logs,bg="#08101c",fg="#dbe7f5",relief="flat",wrap="none",font=("Consolas",9),state="disabled")
        self.logbox.pack(fill="both",expand=True)

        ttk.Label(diag,text="Local environment checks",style="Panel.TLabel",font=("Segoe UI",13,"bold")).pack(anchor="w",pady=(0,9))
        ttk.Button(diag,text="Run diagnostics",style="Accent.TButton",command=self.diagnostics).pack(anchor="w",pady=(0,9))
        self.diagbox=tk.Text(diag,bg="#08101c",fg=FG,relief="flat",wrap="word",font=("Consolas",9),state="disabled")
        self.diagbox.pack(fill="both",expand=True)
        foot=ttk.Frame(shell); foot.pack(fill="x",pady=(10,0))
        ttk.Label(foot,text="Local development tools · No source or environment values are modified",style="Muted.TLabel").pack(side="left")
        ttk.Button(foot,text="GitHub repository",command=lambda:webbrowser.open(GITHUB)).pack(side="right")

    def project_dir(self, alert=True):
        p=Path(self.project.get()).expanduser()
        if not p.is_dir() or not (p/"package.json").is_file():
            if alert: messagebox.showerror("Project not found","Choose the project folder containing package.json.")
            return None
        return p

    def port_num(self, alert=True):
        try:
            n=int(self.port.get())
            if 1<=n<=65535:return n
        except ValueError: pass
        if alert:messagebox.showerror("Invalid port","Enter a port from 1 to 65535.")
        return None

    @property
    def url(self): return f"http://127.0.0.1:{self.port_num(False) or 3000}"

    def save(self):
        n=self.port_num()
        if n is None:return
        try:CONFIG.write_text(json.dumps({"project":self.project.get(),"port":n},indent=2),encoding="utf-8")
        except Exception as e:self.log(f"Could not save settings: {e}")
        self.log("Dashboard settings saved."); self.refresh_env()

    def browse(self):
        p=filedialog.askdirectory(title="Select AfterGlow project",initialdir=self.project.get() if Path(self.project.get()).is_dir() else str(Path.home()))
        if p:self.project.set(p);self.save();self.diagnostics()

    def set_status(self,s):
        colors={"RUNNING":("#123b32",GREEN),"STARTING":("#493817",AMBER),"STOPPING":("#493817",AMBER),"STOPPED":("#263142",MUTED),"ERROR":("#4a202b",RED)}
        bg,fg=colors[s];self.pill.configure(text="● "+s,bg=bg,fg=fg)
        self.start_btn.configure(state="disabled" if s in ("RUNNING","STARTING") else "normal")
        self.stop_btn.configure(state="normal" if s=="RUNNING" else "disabled")
        self.restart_btn.configure(state="disabled" if s in ("STARTING","STOPPING") else "normal")

    def port_busy(self,n):
        try:
            with socket.create_connection(("127.0.0.1",n),timeout=.4):return True
        except OSError:return False

    def start(self):
        if self.process and self.process.poll() is None:self.log("A server managed by this dashboard is already running.");return
        p=self.project_dir()
        if not p:return
        n=self.port_num()
        if n is None:return
        if not shutil.which("npm"):
            messagebox.showerror("npm not found","Install Node.js/npm or correct your PATH.");return
        if self.port_busy(n):
            messagebox.showwarning("Port already in use",f"Port {n} is already responding. The dashboard will not launch a duplicate server.")
            self.log(f"Start blocked: port {n} is in use.");return
        self.save();self.set_status("STARTING");self.started=time.time()
        self.log(f"Starting in {p}");self.log("Command: npm run dev")
        try:
            self.process=subprocess.Popen(["cmd.exe","/d","/s","/c","npm run dev"],cwd=str(p),
                stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,
                text=True,encoding="utf-8",errors="replace",bufsize=1,
                creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            threading.Thread(target=self.read_output,args=(self.process,"server"),daemon=True).start()
            self.root.after(900,self.confirm_start)
        except Exception as e:self.process=None;self.set_status("ERROR");self.log(f"Start failed: {e}")

    def read_output(self,proc,label):
        try:
            for line in proc.stdout:self.events.put(("log",line.rstrip()))
        except Exception as e:self.events.put(("log",f"Output reader error: {e}"))
        finally:
            code=proc.poll()
            if code is not None:self.events.put(("exit",(proc,label,code)))

    def confirm_start(self):
        if self.process and self.process.poll() is None:self.set_status("RUNNING")
        elif self.process:self.set_status("ERROR");self.process=None

    def stop(self):
        p=self.process
        if not p or p.poll() is not None:self.process=None;self.set_status("STOPPED");self.log("No managed server is running.");return
        self.set_status("STOPPING");self.log("Stopping server process tree...")
        threading.Thread(target=self.stop_tree,args=(p,),daemon=True).start()

    def stop_tree(self,p):
        try:
            if os.name=="nt":subprocess.run(["taskkill","/PID",str(p.pid),"/T","/F"],capture_output=True,text=True,timeout=12,check=False)
            else:p.terminate();p.wait(timeout=5)
        except Exception as e:
            self.events.put(("log",f"Stop warning: {e}"))
            try:p.kill()
            except Exception:pass
        self.events.put(("stopped",p))

    def restart(self):
        if not self.process or self.process.poll() is not None:self.process=None;self.start();return
        self.stop();self.root.after(250,self.wait_restart)

    def wait_restart(self):
        if self.pill.cget("text").endswith("STOPPING"):self.root.after(250,self.wait_restart)
        else:self.start()

    def build(self):
        p=self.project_dir()
        if not p:return
        try:data=json.loads((p/"package.json").read_text(encoding="utf-8"))
        except Exception as e:messagebox.showerror("package.json error",str(e));return
        if "build" not in data.get("scripts",{}):
            messagebox.showwarning("No build script","package.json does not define npm run build.");return
        if self.build_process and self.build_process.poll() is None:
            messagebox.showinfo("Build running","A build is already running.");return
        self.log("Running existing project script: npm run build")
        try:
            self.build_process=subprocess.Popen(["cmd.exe","/d","/s","/c","npm run build"],cwd=str(p),
                stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,
                text=True,encoding="utf-8",errors="replace",bufsize=1,
                creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            threading.Thread(target=self.read_output,args=(self.build_process,"build"),daemon=True).start()
        except Exception as e:self.log(f"Build failed to start: {e}")

    def check_health(self):
        threading.Thread(target=self.health_worker,daemon=True).start()

    def health_worker(self):
        try:
            req=urllib.request.Request(self.url,headers={"User-Agent":"AfterGlow-Dev-Dashboard"})
            with urllib.request.urlopen(req,timeout=3) as r:self.events.put(("health",f"HTTP {r.status}"))
        except urllib.error.HTTPError as e:self.events.put(("health",f"HTTP {e.code}"))
        except Exception:self.events.put(("health","UNREACHABLE"))

    def health_loop(self):
        self.check_health()
        if not self.closing:self.root.after(6000,self.health_loop)

    def metrics(self):
        c=cpu_percent();self.cpu.set(f"{c:.0f}%" if c is not None else "—")
        m=memory_stats();self.ram.set(f"{m[0]}% ({m[1]:.1f}/{m[2]:.1f} GB)" if m else "—")
        if self.process and self.process.poll() is None and self.started:
            s=int(time.time()-self.started);self.uptime.set(f"{s//3600:02d}:{s%3600//60:02d}:{s%60:02d}")
        else:self.uptime.set("—")
        if not self.closing:self.root.after(1500,self.metrics)

    def diagnostics(self):
        p=self.project_dir(False);n=self.port_num(False) or 3000
        lines=[f"Project folder: {'FOUND' if p else 'INVALID'}",f"Project: {self.project.get()}",
               f"package.json: {'FOUND' if p and (p/'package.json').exists() else 'MISSING'}",
               f".env.local: {'PRESENT' if p and (p/'.env.local').exists() else 'NOT FOUND'} (contents are not read)",
               f"Node.js: {shutil.which('node') or 'NOT FOUND'}",f"npm: {shutil.which('npm') or 'NOT FOUND'}",
               f"Port {n}: {'IN USE' if self.port_busy(n) else 'AVAILABLE'}",f"Git: {shutil.which('git') or 'NOT FOUND'}"]
        if p:
            try:
                scripts=json.loads((p/"package.json").read_text(encoding="utf-8")).get("scripts",{})
                lines += [f"dev script: {'FOUND' if 'dev' in scripts else 'MISSING'}",f"build script: {'FOUND' if 'build' in scripts else 'MISSING'}"]
            except Exception as e:lines.append(f"package.json parse error: {e}")
        lines += ["","Deployment is not automated. The dashboard can run your existing local build script only.",
                  "Hosting target, credentials workflow, and deployment procedure must be explicitly approved before deployment automation is added."]
        self.diagbox.configure(state="normal");self.diagbox.delete("1.0","end");self.diagbox.insert("end","\n".join(lines));self.diagbox.configure(state="disabled")
        self.refresh_env()

    def refresh_env(self):
        p=Path(self.project.get());lines=[f"Project: {p}",f"Server URL: {self.url}",
            f"Node: {shutil.which('node') or 'Not detected'}",f"npm: {shutil.which('npm') or 'Not detected'}",
            f"Git: {shutil.which('git') or 'Not detected'}",
            f".env.local: {'Present' if p.is_dir() and (p/'.env.local').exists() else 'Not detected'}",
            "Environment file contents are never opened or displayed."]
        self.env.configure(state="normal");self.env.delete("1.0","end");self.env.insert("end","\n".join(lines));self.env.configure(state="disabled")

    def open_browser(self):webbrowser.open(self.url);self.log(f"Opened {self.url}")
    def open_folder(self):
        p=self.project_dir()
        if p and os.name=="nt":os.startfile(str(p))
    def open_code(self):
        p=self.project_dir()
        if not p:return
        code=shutil.which("code")
        if code:subprocess.Popen([code,str(p)],cwd=str(p))
        else:messagebox.showwarning("VS Code not found","The 'code' command is not available on PATH.")
    def open_shell(self):
        p=self.project_dir()
        if p and os.name=="nt":subprocess.Popen(["powershell.exe","-NoExit","-Command",f"Set-Location -LiteralPath '{str(p).replace(chr(39),chr(39)*2)}'"])

    def log(self,msg):
        self.logs.append(f"[{datetime.now():%H:%M:%S}] {msg}");self.render_logs()
    def render_logs(self):
        if not hasattr(self,"logbox"):return
        q=self.filter.get().lower().strip()
        shown=[x for x in self.logs if q in x.lower()]
        self.logbox.configure(state="normal");self.logbox.delete("1.0","end")
        if shown:self.logbox.insert("end","\n".join(shown)+"\n");self.logbox.see("end")
        self.logbox.configure(state="disabled")
    def clear(self):self.logs.clear();self.render_logs()
    def export(self):
        if not self.logs:messagebox.showinfo("No logs","There are no log entries to export.");return
        f=filedialog.asksaveasfilename(defaultextension=".log",initialfile=f"afterglow-{datetime.now():%Y%m%d-%H%M%S}.log")
        if f:Path(f).write_text("\n".join(self.logs)+"\n",encoding="utf-8");self.log(f"Logs exported to {f}")

    def drain(self):
        try:
            while True:
                kind,val=self.events.get_nowait()
                if kind=="log":self.log(val)
                elif kind=="health":self.health.set(val)
                elif kind=="exit":
                    proc,label,code=val;self.log(f"{label} exited with code {code}.")
                    if label=="server" and self.process is proc:self.process=None;self.started=None;self.set_status("STOPPED" if code==0 else "ERROR")
                    if label=="build" and self.build_process is proc:self.build_process=None;self.log("Build completed successfully." if code==0 else "Build failed.")
                elif kind=="stopped":
                    if self.process is val:self.process=None;self.started=None
                    self.set_status("STOPPED");self.log("Server process tree stopped.")
        except queue.Empty:pass
        if not self.closing:self.root.after(100,self.drain)

    def close(self):
        running=self.process and self.process.poll() is None
        building=self.build_process and self.build_process.poll() is None
        if running or building:
            ans=messagebox.askyesnocancel("Close dashboard","A server/build is running.\n\nYes: stop processes and close\nNo: leave processes running and close\nCancel: return")
            if ans is None:return
            if ans:
                if running:
                    try:subprocess.run(["taskkill","/PID",str(self.process.pid),"/T","/F"],capture_output=True,timeout=8)
                    except Exception:pass
                if building:
                    try:subprocess.run(["taskkill","/PID",str(self.build_process.pid),"/T","/F"],capture_output=True,timeout=8)
                    except Exception:pass
        self.closing=True;self.root.destroy()


if __name__=="__main__":
    root=tk.Tk()
    Dashboard(root)
    root.mainloop()
