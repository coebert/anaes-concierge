"""Local-only rendered role + mobile audit. No real account or backend.
Run: python3 tests/e2e/release-readiness-mobile.spec.py
Requires Playwright Chromium; starts a fresh Vite server and a loopback
Supabase-shaped fixture server using a dummy publishable key. The browser
blocks requests to every other origin. No production tokens or records.
"""
import base64
import datetime as dt
import json
import os
import subprocess
import threading
import time
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

APP = "http://127.0.0.1:48320"
DB = "http://127.0.0.1:48321"
NOW = dt.datetime.now(dt.timezone.utc)
TODAY = NOW.date()
STAMP = NOW.isoformat()
ACCOUNTS = {
    "consultant": ("00000000-0000-4000-8000-000000000001", "staff", "consultant", True),
    "trainee": ("00000000-0000-4000-8000-000000000002", "staff", "trainee", True),
    "coordinator": ("00000000-0000-4000-8000-000000000003", "rota_coordinator", "consultant", True),
    "inactive": ("00000000-0000-4000-8000-000000000004", "staff", "consultant", False),
}
BY_ID = {v[0]: (k, *v) for k, v in ACCOUNTS.items()}
REQUESTS = Counter()
DUTY = {"value": "spa"}
COVERAGE = {"partial": False}

def b64(v):
    return base64.urlsafe_b64encode(json.dumps(v).encode()).decode().rstrip("=")

def user_info(uid, name):
    return {"id":uid,"aud":"authenticated","role":"authenticated",
            "email":name+"@fixture.test","app_metadata":{"provider":"email"},
            "user_metadata":{"full_name":"Fixture "+name},"created_at":STAMP}

def session(name):
    uid, _, _, _ = ACCOUNTS[name]
    exp = int(NOW.timestamp()) + 3600
    jwt = b64({"alg":"HS256","typ":"JWT"})+"."+b64({
        "sub":uid,"aud":"authenticated","role":"authenticated","exp":exp,
        "iat":int(NOW.timestamp()),"email":name+"@fixture.test"
    })+".Zml4dHVyZQ"
    return {"access_token":jwt,"refresh_token":"local-fixture-only","expires_at":exp,
            "expires_in":3600,"token_type":"bearer","user":user_info(uid,name)}

def weeks(start, end):
    start = dt.date.fromisoformat(start)
    end = dt.date.fromisoformat(end)
    start -= dt.timedelta(days=start.weekday())
    while start <= end:
        yield start.isoformat()
        start += dt.timedelta(days=7)

class Mock(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def reply(self, data, status=200, count=None):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", APP)
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,HEAD,OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "Content-Range")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        if count is not None:
            self.send_header("Content-Range", "0-"+str(max(0,count-1))+"/"+str(count))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)
    def do_OPTIONS(self):
        self.reply({})
    def do_HEAD(self):
        self.do_GET()
    def account(self):
        try:
            mid = self.headers.get("Authorization","").split(".")[1]
            uid = json.loads(base64.urlsafe_b64decode(mid + "="*((-len(mid))%4)))["sub"]
            return BY_ID[uid]
        except Exception:
            return None
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))) or b"{}")
        acc = self.account()
        if "/rpc/get_rota_sync_week_coverage" in self.path and acc:
            REQUESTS[(acc[0],"coverage")] += 1
            return self.reply([{"week_start":w,"days_total":7,"days_ok":7,
                "days_partial_only":0,"days_latest_not_ok":2 if COVERAGE["partial"] else 0,"last_full_ok_at":STAMP,
                "newest_ok_at":STAMP,"latest_attempt_at":STAMP,"latest_attempt_outcome":"ok",
                "tracking_since":STAMP} for w in weeks(body["p_from"],body["p_to"])])
        # Nothing can mutate fixture records via a production-like endpoint.
        if "/rpc/" in self.path and acc:
            return self.reply([])
        return self.reply({"message":"fixture denies mutation"},405)
    def do_GET(self):
        parsed = urlparse(self.path)
        q = parse_qs(parsed.query)
        acc = self.account()
        if not acc:
            return self.reply({"message":"fixture account required"},401)
        name, uid, role, grade, active = acc
        if parsed.path == "/auth/v1/user":
            return self.reply(user_info(uid,name))
        table = parsed.path.rsplit("/",1)[-1]
        REQUESTS[(name,table)] += 1
        prof = {"id":uid,"grade":grade,"full_name":"Fixture "+name,"active":active,
                "left_at":None,"start_date":"2025-01-01","rotation_end_date":"2030-01-01",
                "ltft_days_off":[]}
        if table == "user_roles":
            return self.reply([{"role":role}],count=1)
        if table == "profiles":
            # Supabase maybeSingle GET normally receives an array and converts
            # to one object itself; respect the object Accept variant as well.
            if "vnd.pgrst.object" in self.headers.get("Accept",""):
                return self.reply(prof)
            return self.reply([prof],count=1)
        if table == "clwrota_week_status":
            start = q.get("week_start", ["gte."+str(TODAY-dt.timedelta(days=8)),"lte."+str(TODAY+dt.timedelta(days=35))])
            a,b = [x[4:] for x in start]
            return self.reply([{"week_start":w,"status_code":"published","source_values":["Published"],
                    "rows_seen":1,"planned_rows":1,"actual_rows":0,"observed_at":STAMP,"status_since":STAMP}
                   for w in weeks(a,b)])
        if table == "rota_assignments" and "role_on_list" in q.get("select",[""])[0]:
            return self.reply([{"id":"fixture-duty","staff_id":uid,"supervisor_id":None,
                "attending_consultant_ids":[],"session_date":TODAY.isoformat(),"session":"am",
                "duty_type":DUTY["value"],"role_on_list":None,"theatre_session_id":None,"list":None}])
        return self.reply([],count=0)

def run():
    mock = ThreadingHTTPServer(("127.0.0.1",48321),Mock)
    threading.Thread(target=mock.serve_forever,daemon=True).start()
    # Minimal environment with only loopback DB and a dummy public key.
    # No inherited deployment credentials; explicitly override public and server URLs.
    env = {k:os.environ[k] for k in ("PATH","HOME","TZ","LANG") if k in os.environ}
    env.update({"VITE_SUPABASE_URL":DB,"SUPABASE_URL":DB,
                "VITE_SUPABASE_PUBLISHABLE_KEY":"fixture-public-key",
                "SUPABASE_PUBLISHABLE_KEY":"fixture-public-key"})
    log = open("/tmp/rr-mobile-vite.log","w")
    proc = subprocess.Popen(["npm","run","dev","--","--host","127.0.0.1","--port","48320","--strictPort"],
        cwd=Path(__file__).resolve().parents[2],env=env,stdout=log,stderr=log,start_new_session=True)
    try:
        for _ in range(90):
            if proc.poll() is not None:
                raise AssertionError("Local Vite failed to start; see /tmp/rr-mobile-vite.log")
            try:
                with urlopen(APP+"/login",timeout=2) as resp:
                    if resp.status==200:
                        break
            except Exception:
                time.sleep(1)
        else:
            raise AssertionError("local Vite startup timed out")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True,args=["--no-sandbox"])
            for role,width in [("consultant",320),("consultant",390),("trainee",390),("coordinator",430),("coordinator",1280),("inactive",390)]:
                ctx = browser.new_context(viewport={"width":width,"height":844},timezone_id="Europe/London",is_mobile=width<768,has_touch=width<768,device_scale_factor=1)
                # This browser is allowed to contact only the isolated app and mock.
                ctx.route("**/*",lambda r: r.continue_() if r.request.url.startswith((APP+"/",DB+"/")) else r.abort())
                ctx.add_init_script("if(location.origin==="+json.dumps(APP)+"){localStorage.setItem('sb-127-auth-token',"+json.dumps(json.dumps(session(role)))+");}")
                page = ctx.new_page()
                page.goto(APP+"/rota-intelligence",wait_until="domcontentloaded",timeout=60000)
                if role == "inactive":
                    expect(page.get_by_text("Staff access required",exact=True)).to_be_visible(timeout=60000)
                    assert REQUESTS[(role,"rota_assignments")]==0
                    assert page.get_by_role("heading",name="My rota intelligence").count()==0
                    print("PASS inactive membership: protected content not mounted or requested",flush=True)
                    ctx.close()
                    continue
                expect(page.get_by_role("heading",name="My rota intelligence",exact=True)).to_be_visible(timeout=60000)
                expect(page.get_by_role("heading",name="Upcoming commitments",exact=True)).to_be_visible(timeout=60000)
                expect(page.get_by_text("SPA · Primary",exact=True).first).to_be_visible(timeout=30000)
                assert page.get_by_role("heading",name="Department planning",exact=True).count()==(1 if role=="coordinator" else 0)
                if width<768:
                    nav=page.get_by_role("navigation",name="Mobile workspaces")
                    expect(nav).to_be_visible()
                    expect(nav.get_by_role("link",name="Rota",exact=True)).to_be_visible()
                    expect(nav.get_by_role("button",name="More tools and all workspaces")).to_be_visible()
                    # Touch target and no page-level overflow at narrow widths.
                    box=page.get_by_role("button",name="Show dates needing attention").bounding_box()
                    assert box and box["height"]>=44,box
                    actual=page.evaluate("({view:innerWidth,scroll:document.documentElement.scrollWidth})")
                    assert actual["scroll"]<=actual["view"]+1,actual
                    page.get_by_role("button",name="Show dates needing attention").click()
                    expect(page.get_by_role("button",name="Show all dates")).to_be_visible()
                    page.get_by_role("button",name="Show all dates").click()
                    expect(page.get_by_test_id("wellbeing-diagnostics-panel")).not_to_be_visible()
                    nav.get_by_role("button",name="More tools and all workspaces").click()
                    drawer=page.get_by_role("dialog")
                    expect(drawer).to_be_visible()
                    search=drawer.get_by_role("searchbox",name="Search menu")
                    search.fill("workload equity")
                    if role=="coordinator":
                        expect(drawer.get_by_role("link",name="Workload equity",exact=True)).to_be_visible()
                    else:
                        expect(drawer.get_by_role("link",name="Workload equity",exact=True)).not_to_be_visible()
                    search.fill("my rota intelligence")
                    shortcut=drawer.get_by_role("link",name="My rota intelligence",exact=True)
                    expect(shortcut).to_be_visible()
                    shortcut.click()
                    expect(drawer).not_to_be_visible()
                    expect(page.get_by_role("heading",name="My rota intelligence",exact=True)).to_be_visible()
                if role=="coordinator":
                    show=page.get_by_role("button",name="Show seven-day staffing outlook")
                    expect(show).to_be_visible()
                    expect(page.get_by_text("Seven-day staffing outlook",exact=True)).not_to_be_visible()
                    show.click()
                    expect(page.get_by_text("Seven-day staffing outlook",exact=True)).to_be_visible(timeout=30000)
                    page.get_by_role("button",name="Hide seven-day staffing outlook").click()
                    expect(page.get_by_text("Seven-day staffing outlook",exact=True)).not_to_be_visible()
                if role=="consultant" and width==390:
                    save=page.get_by_role("button",name="Save first review")
                    expect(save).to_be_enabled(timeout=30000)
                    save.click()
                    expect(page.get_by_text("No differences in the",exact=False)).to_be_visible()
                    DUTY["value"]="general_consultant_oncall"
                    page.get_by_role("button",name="Refresh",exact=True).click()
                    expect(page.get_by_text("Recorded details differ",exact=True)).to_be_visible(timeout=30000)
                    DUTY["value"]="spa"
                    COVERAGE["partial"]=True
                    page.reload(wait_until="domcontentloaded",timeout=60000)
                    expect(page.get_by_text("weeks need an import check",exact=False)).to_be_visible(timeout=30000)
                    page.get_by_text("weeks in CLWRota",exact=False).first.click()
                    expect(page.get_by_text("Some dates need re-import",exact=True).first).to_be_visible(timeout=30000)
                    expect(page.get_by_text("2 days with an incomplete latest attempt",exact=True).first).to_be_visible()
                    expect(page.get_by_role("button",name="Save current verified dates")).to_be_disabled()
                    actual=page.evaluate("({view:innerWidth,scroll:document.documentElement.scrollWidth})")
                    assert actual["scroll"]<=actual["view"]+1,actual
                    COVERAGE["partial"]=False
                    print("PASS mixed week: separate evidence, review blocked, no horizontal overflow",flush=True)
                print(f"PASS {role} {width}px: personal duties, correct role tools, responsive controls",flush=True)
                ctx.close()
            browser.close()
    finally:
        import signal
        try: os.killpg(proc.pid,signal.SIGTERM)
        except ProcessLookupError: pass
        mock.shutdown()
        log.close()

if __name__ == "__main__":
    run()
